import { Fragment, lazy, Suspense, useEffect, useRef, useState } from 'react'
import { speechProgress, useActivityTime } from '../../lib/activity-events'
import { apiRequest, currentAttempt, markPersonalReading, rememberCompletion, rememberReadingPosition, ReadingError, request, type Action, type Command, type Lang, type Reading } from './reading-api'
import { backTo, navigate } from '../../lib/student-navigation'
import { HelpAudio } from '../Settings/HelpAudio'
import { ReaderTools, StoryFacts, usePassageTools } from './ReaderTools'
import { hasAnnotations, StoryText, StoryWord } from './StoryWord'
import type { ReadingLesson } from '../../lib/reading-lessons'
import { PageLink } from '../Student/StudentNav'
import { useReadingPause } from '../../hooks/useReadingPause'
import { workOwner } from '../../lib/learner-work'
import { pipAction } from '../../lib/pip-policy'
import { PipPrompt } from './PipPrompt'
import { QuestionHelp } from './QuestionHelp'
import { ReadingHelp } from './ReadingHelp'
import { useTTS } from '../../hooks/useTTS'
import { useSTT } from '../../hooks/useSTT'
import { loadSettings, DEFAULT_SETTINGS } from '../../lib/store'

// A compatible fallback still reads the same event log and keeps manual hints.
const manualOnly = import.meta.env.VITE_WADE_MANUAL_ONLY === '1'

function choiceKey(attempt: string, index: number) {
  return 'lexiguide.city.choice.' + attempt + '.' + index
}

const ReadingWord = import.meta.env.MODE === 'pilot' ? lazy(() => import('../Student/WordReviews').then(m => ({ default: m.ReadingWord }))) : null

// Pilot drafts belong to the authenticated workspace only, never browser storage.
export type ReadingDraft = Pick<Reading, 'version' | 'index' | 'checking' | 'stage'> & { selected: string; draft: string }
type Assignment = {
  attempt: string
  back: string
  learnerKey?: string
  pilot?: boolean
  timeOwner?: string
  words?: boolean
  drafts?: Map<string, ReadingDraft>
}

export function StudentReading({ lang, lesson, assignment }: { lang: Lang; lesson: ReadingLesson; assignment?: Assignment }) {
  const pilot = assignment?.pilot === true
  const drafts = pilot ? assignment?.drafts : undefined
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const [attempt, setAttempt] = useState(() => assignment?.attempt ?? currentAttempt(lesson))
  const [reading, setReading] = useState<Reading | null>(null)
  const tools = usePassageTools()
  const questionCard = useRef<HTMLElement>(null)
  const passage = useRef<HTMLElement>(null)
  const [selected, setSelected] = useState('')
  const [helpOpen, setHelpOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const pending = useRef<Command | null>(null)
  const locked = useRef(false)
  const retryNotice = useRef<HTMLParagraphElement>(null)
  const announceRetry = useRef(false)
  const settingsButton = useRef<HTMLButtonElement>(null)
  const restorePosition = useRef(history.state?.readingPosition)
  const heading = useRef<HTMLHeadingElement>(null)
  const draftKey = 'lexiguide.city.draft.' + attempt + '.' + (reading?.index ?? 0)
  const settings = pilot ? DEFAULT_SETTINGS : loadSettings()
  const { playback, speak, stop } = useTTS({
    rate: settings.ttsSpeed, enabled: settings.ttsEnabled && !!reading?.help.listen,
    engine: settings.ttsEngine, voice: settings.ttsVoice,
  })
  useActivityTime(assignment?.timeOwner, reading?.version && !reading.checking && reading.stage !== 'done' && !playback
    ? attempt : undefined, '.lesson-wrap')
  const mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])
  const stt = useSTT(text => setDraft(previous => (previous + ' ' + text).trim().slice(0, 500)),
    !pilot && settings.voiceInputEnabled && !!reading?.help.listen && reading.stage === 'reason', settings.asrLanguage)
  useEffect(() => {
    const controller = new AbortController()
    setBusy(true)
    const opening = pilot
      ? apiRequest<Reading>('/api/pilot/attempts/' + encodeURIComponent(attempt), undefined, controller.signal)
      : request<Reading>('open', { attempt, pack: lesson.pack }, controller.signal)
    opening.then(snapshot => {
      if (controller.signal.aborted) return
      if (!assignment) markPersonalReading(lesson, attempt)
      setReading(snapshot)
      setHelpOpen(!!snapshot.clarification)
      const saved = drafts?.get(attempt)
      const current = saved && saved.version === snapshot.version && saved.index === snapshot.index &&
        saved.checking === snapshot.checking && saved.stage === snapshot.stage ? saved : undefined
      setDraft(pilot ? current?.draft ?? snapshot.reason :
        sessionStorage.getItem('lexiguide.city.draft.' + attempt + '.' + snapshot.index) ?? snapshot.reason)
      const choice = pilot ? current?.selected : sessionStorage.getItem(choiceKey(attempt, snapshot.index))
      setSelected(snapshot.stage === 'evidence' && choice && snapshot.sentences.some(s => s.id === choice) ? choice : '')
      setError('')
    }).catch(e => {
      if (controller.signal.aborted) return
      if (e instanceof ReadingError && [401, 403, 404].includes(e.status)) drafts?.delete(attempt)
      setError(e.message)
    })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [attempt, reload, lesson, assignment?.attempt, drafts])
  useEffect(() => {
    if (!reading) return
    const position = restorePosition.current
    if (position && position.attempt === attempt && position.index === reading.index && position.stage === reading.stage) {
      settingsButton.current?.focus({ preventScroll: true })
      window.scrollTo(0, position.y)
    } else heading.current?.focus()
    restorePosition.current = null
  }, [attempt, reading?.index, reading?.stage])
  useEffect(() => {
    if (reading && !assignment) rememberReadingPosition(attempt, reading)
    if (announceRetry.current && reading?.outcome === 'retry') retryNotice.current?.focus()
    announceRetry.current = false
    if (reading?.completedAt && !assignment) rememberCompletion(lesson, attempt, reading.completedAt)
  }, [attempt, reading])
  useEffect(() => {
    if (!pilot && reading?.stage === 'reason') sessionStorage.setItem(draftKey, draft)
    if (!drafts || !reading) return
    const { version, index, stage, checking } = reading
    if ((stage === 'evidence' && selected) || stage === 'reason') {
      drafts.set(attempt, { version, index, stage, checking, selected, draft })
    } else drafts.delete(attempt)
  }, [attempt, drafts, draftKey, draft, selected, reading, pilot])

  // Policy changes do not increment the student's answer version. Revalidate even when idle.
  useEffect(() => {
    if (!pilot || !reading) return
    const controller = new AbortController()
    const recheck = async () => {
      if (locked.current || document.hidden) return
      try {
        const next = await apiRequest<Reading>('/api/pilot/attempts/' + encodeURIComponent(attempt), undefined, controller.signal)
        if (controller.signal.aborted || locked.current) return
        if (next.version !== reading.version) setReload(n => n + 1)
        else if (next.help.supportVersion !== reading.help.supportVersion || next.help.level !== reading.help.level ||
                 next.help.undo !== reading.help.undo || next.help.suggestion?.target !== reading.help.suggestion?.target) {
          setReading(next)
          setHelpOpen(false)
        }
      } catch (e) {
        if (!controller.signal.aborted && e instanceof ReadingError && [401, 403, 404].includes(e.status)) {
          drafts?.delete(attempt)
          setReading(null)
          setError(e.message)
        }
      }
    }
    const timer = setInterval(recheck, 3000)
    document.addEventListener('visibilitychange', recheck)
    return () => {
      clearInterval(timer)
      controller.abort()
      document.removeEventListener('visibilitychange', recheck)
    }
  }, [pilot, attempt, reading])

  // A tall sticky card can strand its final controls below the viewport.
  useEffect(() => {
    const card = questionCard.current
    if (!card) return
    const measure = () => { card.dataset.fits = String(card.offsetHeight + 32 <= window.innerHeight) }
    const observer = new ResizeObserver(measure)
    observer.observe(card)
    window.addEventListener('resize', measure)
    measure()
    return () => { observer.disconnect(); window.removeEventListener('resize', measure) }
  }, [reading?.stage])

  const blocked = busy || Boolean(pending.current)
  const pause = useReadingPause({
    learner: assignment ? 'assigned.' + (assignment.learnerKey ?? attempt) : 'personal.' + workOwner(),
    attempt, reading: pilot || manualOnly ? null : reading, blocked: blocked || helpOpen, playing: !!playback && playback.phase !== 'unavailable',
    recording: stt.listening, transcribing: stt.processing,
  })

  async function submit(action: Action, value = '') {
    if (!reading || locked.current) return false
    locked.current = true
    setBusy(true)
    stop()
    setError('')
    let command = pending.current ?? { action, value, requestId: crypto.randomUUID(), version: reading.version }
    pending.current = command
    try {
      const path = encodeURIComponent(attempt) + '/actions'
      const send = (cmd: Command) => pilot
        ? apiRequest<Reading>('/api/pilot/attempts/' + path, { ...cmd, supportVersion: reading?.help.supportVersion })
        : request<Reading>(path, cmd)
      let updated = await send(command)
      // A retry may return a later snapshot if another window already moved on.
      // Only chain a new request from the exact version of this choice.
      if (mounted.current && command.action === 'pause-choice' && command.value === 'help'
        && updated.version === command.version + 1) {
        const next = pipAction(updated)
        if (next) {
          command = { action: next === 'step' ? 'clarify' : next, value: next === 'step' ? 'step' : '',
            requestId: crypto.randomUUID(), version: updated.version }
          pending.current = command
          updated = await send(command)
        }
      }
      pending.current = null
      if (!mounted.current) return false
      if (!pilot) pause.completed(command, updated)
      announceRetry.current = command.action === 'pick' && updated.outcome === 'retry'
      setReading(updated)
      const questionChanged = reading.index !== updated.index || reading.checking !== updated.checking
      if (questionChanged || reading.stage !== updated.stage || reading.help.level !== updated.help.level) setHelpOpen(false)
      if (command.action === 'clarify' && updated.clarification?.seq === command.version + 1) setHelpOpen(true)
      if (command.action === 'pick' || command.action === 'skip' || command.action === 'skip-check') {
        if (!pilot) sessionStorage.removeItem(choiceKey(attempt, reading.index))
        setSelected('')
      }
      if (questionChanged) {
        tools.setFocusParagraph(0)
        setSelected(!pilot && updated.stage === 'evidence' ? sessionStorage.getItem(choiceKey(attempt, updated.index)) ?? '' : '')
      }
      if (questionChanged || (reading.stage === 'reason' && updated.stage !== 'reason')) {
        if (!pilot) sessionStorage.removeItem(draftKey)
        setDraft('')
      }
      if (command.action === 'listen' && updated.help.listen && updated.index === reading.index) {
        speak({ target: {kind: 'task', id: attempt + '.' + updated.index}, localSpeechOnly: true,
          onProgress: pilot ? speechProgress(assignment?.timeOwner, attempt) : undefined,
          text: updated.sentences.map(s => s.text).join(' '), lang: 'en' })
      }
      return true
    } catch (e) {
      if (pilot && e instanceof ReadingError && [401, 403, 404].includes(e.status)) {
        pending.current = null
        drafts?.delete(attempt)
        setReading(null)
        setError(e.message)
      } else if (e instanceof ReadingError && [400, 404, 409].includes(e.status)) {
        pending.current = null
        setReload(n => n + 1)
      } else {
        setError(e instanceof Error ? e.message : 'Connection lost.')
      }
      return false
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  const retry = () => pending.current ? void submit(pending.current.action, pending.current.value) : setReload(n => n + 1)
  const issue = error && <div role="alert" className="reading-issue">{t(error, '暫時無法連線，請再試一次。')} <button onClick={retry} disabled={busy}>{t('Try again','重試')}</button></div>
  if (!reading) return <main className="lesson-wrap reader-page">{issue || <p role="status">{t('Opening the story…','正在開啟故事…')}</p>}</main>
  const startCheck = reading.checkAvailable && reading.check.status === 'not-started' && (reading.stage === 'evidence' || reading.stage === 'done') &&
    <button type="button" disabled={blocked} onClick={() => void submit('start-check')}>{t('Try an independent question','試一道獨立題')}</button>
  const teacherLink = '#city-report/' + reading.report
  const review = !!reading.reviewed?.length && <details className="reading-review"><summary>{t('Review previous answers', '回看已完成的題目')}</summary>
    {reading.reviewed.map(q => <section key={q.number}><h3 lang="en">{q.number}. {q.question}</h3>
      {q.sentence && <blockquote lang="en">{q.sentence}</blockquote>}{q.reason && <p dir="auto" lang="">{q.reason}</p>}<p>{t('Hints used', '使用提示')} · {q.hints}</p></section>)}
  </details>
  if (reading.stage === 'done') return <main className="lesson-wrap reader-page">
    {issue}
    <section className="lesson-finish">
      <div className="finished-story">
        <svg aria-hidden="true" viewBox="0 0 92 92" width="92" height="92" fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round">
          <circle cx="46" cy="46" r="43" fill="#fbe9b4" stroke="none" />
          <path d="M14 31q17-4 32 4 15-8 32-4v39q-15-5-32 4-17-9-32-4z" fill="#fffdf8" />
          <path d="M46 40v33m-24-29 15 3m-15 8 15 3m18-6 5 5 11-13" />
          <path d="m42 12 4 8 9 1-7 6 2 9-8-5-8 5 2-9-7-6 9-1z" fill="#f6c445" />
        </svg>
        <div><p>{t('Reading complete','閱讀完成')}</p>
          <h1 tabIndex={-1} ref={heading} lang="en">{reading.title}</h1></div>
      </div>
      {!!reading.reviewed?.length && <div className="finish-summary">
        <p>{t('Questions reviewed', '回顧題數')} <strong>{reading.reviewed.length}</strong></p>
        <p>{t('Hints used', '使用提示')} <strong>{reading.reviewed.reduce((sum, question) => sum + question.hints, 0)}</strong></p>
      </div>}
      <p>{t('Your evidence, hints and explanations are in the report.','你所選的證據、提示和解釋已記錄在報告內。')}</p>
      {review}
      <div className="lesson-actions">{pilot ? null : assignment ? <PageLink href={assignment.back}>{t('Back to classwork','返回課業')}</PageLink> : <><PageLink className="lesson-cta" href="#read">{t('Back to Read','返回閱讀書架')}</PageLink>
        <PageLink href={'#words/' + lesson.wordPack}>{t('Story words','故事詞包')}</PageLink>
        <PageLink href="#me/progress">{t('My Progress','我的學習進度')}</PageLink>
        <PageLink href="#student-home">{t('Done for today','結束今天的練習')}</PageLink>
        </>}{!pilot && <a href={teacherLink}>{t('View the report','查看報告')}</a>}
        {startCheck}
        {!assignment && <button disabled={blocked} onClick={() => { setReading(null); setAttempt(currentAttempt(lesson, true)) }}>{t('Start a new reading','重新閱讀')}</button>}</div>
    </section></main>

  const picking = reading.stage === 'evidence'
  const paragraphs = [...new Set(reading.sentences.map(s => s.paragraph))]
  const lastPick = reading.picks.at(-1)
  const selectingHelp = blocked || stt.listening || stt.processing
  const chosenText = reading.sentences.find(s => s.id === (picking ? selected : lastPick?.id))?.text
  const allowMarking = !reading.checking && !reading.help.independent && reading.help.chinese && reading.help.level >= 3
  const goToStory = () => {
    const target = passage.current?.querySelector<HTMLElement>('.story-sentence[data-selected=true][tabindex]') ??
      passage.current?.querySelector<HTMLInputElement>('input:checked:enabled') ??
      passage.current?.querySelector<HTMLInputElement>('input:enabled') ?? passage.current
    target?.focus()
    target?.scrollIntoView({ block: 'center' })
  }
  return <main className="lesson-wrap reader-page">
    {!manualOnly && <PipPrompt lang={lang} action={pause.action} onChoice={choice => {
      pause.dismiss(choice)
      void submit('pause-choice', choice)
    }} />}
    {!pilot && <div className="reading-navigation">
      <button className="lesson-link" onClick={() => assignment ? navigate(assignment.back) : backTo('#read')}>{t('← Back', '← 返回')}</button>
      {!assignment && <button ref={settingsButton} disabled={selectingHelp} onClick={() => {
        history.replaceState({ ...history.state, readingPosition: { attempt, index: reading.index, stage: reading.stage, y: window.scrollY } }, '')
        navigate('#me/settings')
      }}>{t('Settings','設定')}</button>}
    </div>}
    <div className="lesson-heading">
      <div><h1 lang="en">{reading.title}</h1>
        {reading.checking ? <p className="story-facts">{t('Independent passage', '獨立短文')}</p> : <StoryFacts lesson={lesson} />}
      </div>
      {!pilot && <a href={teacherLink} target="_blank" rel="noreferrer">{t('Open live teacher report ↗','另開即時教師報告 ↗')}</a>}
    </div>
    {issue}
    <div className="lesson-columns">
      <section className="question-card" ref={questionCard} aria-labelledby="reading-question">
        <div className="question-progress"><span>{reading.checking ? t('Independent passage · 1 / 1','獨立短文 · 1 / 1') : t('Question','問題') + ' ' + (reading.index + 1) + ' / ' + reading.total}</span>
          <span className="question-dots" aria-hidden="true">{Array.from({ length: reading.checking ? 1 : reading.total }, (_, i) => <i key={i} data-current={i <= reading.index} />)}</span></div>
        <h2 ref={heading} tabIndex={-1} id="reading-question" lang="en">{reading.question?.en}</h2>
        {reading.question?.zh && !reading.help.independent && reading.help.chinese && <>
          <p lang="zh-Hant">{reading.question.zh}</p>
          {reading.help.listen && <HelpAudio lang={lang} text={reading.question.zh} id={reading.pack + '-' + reading.index} />}
        </>}
        {picking && <>
          <p><strong>{t('Step 1. ', '第 1 步　')}</strong>{t('Choose a sentence in the story, then check your evidence.','在故事中選一句，再核對證據。')}</p>
          {chosenText && <blockquote lang="en">{chosenText}</blockquote>}
        </>}
        <a className={picking && !selected ? 'passage-jump lesson-cta' : 'passage-jump'} href="#passage-choices"
          onClick={e => { e.preventDefault(); goToStory() }}>{!picking && chosenText
            ? t('View my evidence ↓', '回看我選的證據 ↓') : t('Go to the sentences ↓','跳到可選句子 ↓')}</a>
        {picking && <>
          {reading.outcome === 'retry' && <p className="lesson-note" role="status" ref={retryNotice} tabIndex={-1}>{reading.help.level === 1
            ? t('Choice recorded. You can try again.', '已記錄選句，你可以再試。')
            : t('Try another sentence. What part of the question does it explain?','試選另一句。它能解釋問題的哪一部分？')}</p>}
          {reading.offeredHint && <p className="lesson-note">{t('Hint 1 offered','已提供提示 1')} · {reading.offeredHint[lang]}</p>}
          {reading.hints.length > 0 && <ol className="lesson-hints" aria-live="polite">{reading.hints.map((hint, i) => <li key={i}>{hint[lang]}</li>)}</ol>}
          {selected && <button className="lesson-cta" disabled={blocked} onClick={() => void submit('pick', selected)}>{t('Check my evidence','核對證據')}</button>}
          {reading.help.level === 2 && !reading.help.locked && (reading.help.ceiling ?? 4) > 2 && reading.hints.length >= reading.hintLimit &&
            <button disabled={blocked} onClick={() => void submit('more')}>{t('Switch to Guided for more hints','轉用引導級別取得更多提示')}</button>}
          {!reading.help.independent && reading.picks.length >= 2 && <button className="lesson-link" disabled={blocked} onClick={() => void submit('skip')}>{t('Ask my teacher and move on','請老師跟進並繼續')}</button>}
        </>}
        <ReadingHelp reading={reading} lang={lang} disabled={selectingHelp} onAction={action => void submit(action)} />
        <div className="reader-aids">
          {!manualOnly && <QuestionHelp reading={reading} lesson={lesson} lang={lang} disabled={selectingHelp}
            open={helpOpen} onOpen={setHelpOpen} onAsk={kind => void submit('clarify', kind)}
            onEvidence={chosenText ? goToStory : undefined} />}
          {reading.help.chinese && !reading.question?.zh && <button disabled={blocked} onClick={() => void submit('translate')}>{t('Show Chinese question','顯示中文題目')}</button>}
          {picking && reading.hints.length < reading.hintLimit && <button disabled={blocked} onClick={() => void submit('hint')}>{reading.offeredHint ? t('Use hint 1','使用提示 1') : reading.hints.length ? t('Next hint','下一個提示') : t('Get a hint','取提示')}</button>}
          {picking && reading.hintLimit > 0 && <small>{t('Hints used', '已用提示')} · {reading.hints.length} / {reading.hintLimit}</small>}
        </div>
        {!picking && lastPick?.matched && chosenText && <blockquote lang="en">{chosenText}</blockquote>}
        {reading.stage === 'reason' && <form onSubmit={e => {e.preventDefault(); if (draft.trim()) void submit('reason', draft.trim())}}>
          <strong>{t('Step 2. ', '第 2 步　')}</strong><label htmlFor="reading-reason">{t('Why does this sentence support your answer?','為甚麼這句話能支持你的答案？')}</label>
          {reading.outcome === 'revise' && <p role="status" className="lesson-note">{reading.help.level === 1
            ? t('Explanation recorded. You can revise it for teacher review.', '已記錄解釋，你可以修改後交老師覆核。')
            : t('Try connecting one word in the sentence to the question. Your teacher can review your next explanation.','試把句中一個詞與問題連起來。老師可以跟進你下一次的解釋。')}</p>}
          {reading.help.frame && !reading.frame && <button type="button" disabled={blocked} onClick={() => void submit('frame')}>{t('Show a sentence frame','顯示句式支架')}</button>}
          {reading.frame && <p className="lesson-note">{reading.frame[lang]}</p>}
          <textarea spellCheck={reading.help.level !== 1} id="reading-reason" value={draft} onChange={e => setDraft(e.target.value)} maxLength={500} rows={3} disabled={blocked}/>
          <div className="lesson-actions"><button className="lesson-cta" disabled={blocked || !draft.trim() || stt.listening || stt.processing}>{t('Submit explanation','提交解釋')}</button>
          {reading.help.listen && settings.voiceInputEnabled && stt.supported && <button type="button" disabled={blocked || stt.processing} onClick={() => stt.listening ? void stt.onFinish() : stt.toggle()}>
            {stt.listening ? t('Finish recording','結束錄音') : stt.processing ? t('Transcribing…','正在轉寫…') : t('Dictate a draft','口述草稿')}</button>}</div>
        </form>}
        {reading.stage === 'resolved' && <>{reading.reason && <p className="reading-response">
          <strong>{t('My explanation', '我的解釋')}</strong> <span dir="auto">{reading.reason}</span>
        </p>}<p className="reader-feedback" role="status">{reading.outcome === 'accepted'
          ? t('You connected the evidence to your answer.','你已用證據說明答案。')
          : t('Saved for your teacher to review. You can continue.','已記錄，老師可稍後跟進。你可以繼續。')}</p>
          <button className="lesson-cta" disabled={blocked} onClick={() => void submit('next')}>{reading.checking ? t('Finish check','完成獨立題') : reading.index + 1 === reading.total ? t('Finish reading','完成閱讀') : t('Next question','下一題')}</button></>}
      </section>
      <section className="passage" ref={passage} data-large={tools.large} tabIndex={-1} id="passage-choices" aria-label={t('Story sentences','故事句子')}>
        <ReaderTools tools={tools} paragraphs={paragraphs} markings={allowMarking && hasAnnotations(reading.sentences)}
          markingNote={reading.checking || reading.help.independent ? t('Word markings are off for this check.', '本次檢查不顯示詞語標註。')
            : !allowMarking ? t('Word markings are off at this support level.', '目前支援級別不顯示詞語標註。') : undefined}>
          {settings.ttsEnabled && reading.help.listen && <div className="help-controls">
            {playback && playback.phase !== 'unavailable' ? <button onClick={stop}>{t('Stop reading aloud','停止朗讀')}</button> :
              <button disabled={blocked} onClick={() => void submit('listen')}>{t('Listen to the story','聆聽故事')}</button>}
            {playback?.phase === 'unavailable' && <span role="status">{t('Audio unavailable on this device.','此裝置暫時無法朗讀。')}</span>}
          </div>}
        </ReaderTools>
        <div className="passage-title"><h2>{t('The story','故事原文')}</h2>
        <a className="return-question" href="#reading-question" onClick={event => {
          event.preventDefault()
          heading.current?.focus()
          heading.current?.scrollIntoView({ block: 'center' })
        }}>{t('Back to question', '返回問題')}</a></div>
        <fieldset><legend className="visually-hidden">{t('Choose your evidence','選取證據')}</legend>
          {paragraphs.map(p => <div className="story-paragraph" key={p} data-focused={tools.focusParagraph === p}><h3>{t('Paragraph','段落')} {p}</h3>
            {reading.sentences.filter(s => s.paragraph === p).map(s =>
              <Fragment key={s.id}><label className="story-sentence" data-selected={(picking ? selected : lastPick?.id) === s.id}
                tabIndex={!picking && lastPick?.id === s.id ? -1 : undefined}>
                <input disabled={!picking || blocked} type="radio" name="evidence" value={s.id} checked={(picking ? selected : lastPick?.id) === s.id} onChange={() => {
                  if (!pilot) sessionStorage.setItem(choiceKey(attempt, reading.index), s.id)
                  setSelected(s.id)
                }} />
                <StoryText text={s.text} sentenceId={s.id} enabled={allowMarking} mode={tools.marking} /></label>
              {ReadingWord && pilot && assignment?.words && !reading.checking && !reading.help.independent &&
                reading.help.level >= 3 && lesson.glosses[s.id] && <Suspense fallback={null}>
                  <ReadingWord lang={lang} source={lesson.pack} sentenceId={s.id} term={lesson.glosses[s.id].term}
                    disabled={selectingHelp} chinese={reading.help.chinese} onLookup={() => submit('gloss', s.id)} />
                </Suspense>}
              {!assignment && !reading.checking && !reading.help.independent && reading.help.level >= 3 && lesson.glosses[s.id] &&
                <StoryWord sentenceId={s.id} lang={lang} lesson={lesson} disabled={selectingHelp} onLookup={() => submit('gloss', s.id)} word={lesson.glosses[s.id]} sentence={s.text} chinese={reading.help.chinese} />}
              </Fragment>)}</div>)}
        </fieldset>
        {picking && <button className="lesson-cta" disabled={blocked || !selected} onClick={() => void submit('pick', selected)}>{t('Submit selected sentence','提交所選句子')}</button>}
      </section>
    </div>
    {review}
    {startCheck && <div className="lesson-actions">{startCheck}</div>}
  </main>
}
