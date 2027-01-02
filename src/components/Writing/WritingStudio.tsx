import { useEffect, useRef, useState } from 'react'
import { useLocale } from '../../lib/locale'
import { uiText } from '../../lib/ui-copy'
import { PageLink } from '../Student/StudentNav'
import { navigate } from '../../lib/student-navigation'
import { loadSettings } from '../../lib/store'
import { shortEmail, writingReadyForReview, type WritingSubmission } from '../../lib/writing-tasks'
import { workOwner } from '../../lib/learner-work'
import { useSTT } from '../../hooks/useSTT'
import { useTTS } from '../../hooks/useTTS'
import './study.css'

export const writingSteps = ['understand', 'plan', 'write', 'improve', 'feedback'] as const
type Step = typeof writingSteps[number]
interface PersonalPrompt { prompt: string; audience: string; genre?: string; target?: number }
interface Draft {
  custom?: PersonalPrompt
  notes: string[]
  text: string
  subject?: string
  revision?: WritingSubmission
  initial: string | null
  step: Step
  checks: boolean[]
  exam: boolean
}
const emptyDraft = (): Draft => ({ notes: ['', '', '', ''], text: '', initial: null, step: 'understand', checks: [false, false, false], exam: false })
export const personalWritingKey = (task: string) => 'lexiguide.composition.' + workOwner() + '.' + task
export function createPrompt(custom: PersonalPrompt) {
  const id = 'custom-' + crypto.randomUUID()
  localStorage.setItem(personalWritingKey(id), JSON.stringify({ ...emptyDraft(), custom }))
  return id
}
export function readPrompt(key: string) {
  return readDraft(key).custom
}
export function resumeWriting(key: string) {
  return restoredDraft(key).step
}
function restoredDraft(key: string): Draft {
  return JSON.parse(sessionStorage.getItem(key + '.unsaved') ?? 'null') ?? readDraft(key)
}
function readDraft(key: string): Draft {
  return JSON.parse(localStorage.getItem(key) ?? 'null') ?? emptyDraft()
}
interface Props {
  title: string
  prompt: string
  audience: string
  recordKey: string
  base: string
  back: string
  step: string
  writingTask?: string
  rubric?: string
  latest?: WritingSubmission | null
  submit?: (message: WritingSubmission) => Promise<void>
}
const criteria = ['I named the place or situation.', 'My ideas are in an order the reader can follow.', 'I explained why this detail matters.']

export function WritingStudio({ title, prompt, audience, recordKey, base, back, step: requested, writingTask, rubric, latest, submit }: Props) {
  const { t, lang } = useLocale()
  const copy = uiText(lang)
  const recovery = recordKey + '.unsaved'
  const [draft, setDraft] = useState<Draft>(() => restoredDraft(recordKey))
  const saved = useRef(localStorage.getItem(recordKey))
  const [error, setError] = useState<'draftError' | 'submitError'>()
  const [conflict, setConflict] = useState(() => !!sessionStorage.getItem(recovery))
  const [sending, setSending] = useState(false)
  const [voiceText, setVoiceText] = useState('')
  const step = writingSteps.includes(requested as Step) ? requested as Step : 'understand'
  const settings = loadSettings()
  const field = useRef<HTMLTextAreaElement>(null)
  const [expanded, expand] = useState(() => matchMedia('(min-width: 1021px)').matches)
  const [startersOpen, showStarters] = useState(() => matchMedia('(min-width: 1021px)').matches)
  useEffect(() => {
    const desktop = matchMedia('(min-width: 1021px)')
    const resize = () => { expand(desktop.matches); showStarters(desktop.matches) }
    desktop.addEventListener('change', resize)
    return () => desktop.removeEventListener('change', resize)
  }, [])
  const stt = useSTT(setVoiceText, settings.voiceInputEnabled && !draft.exam && step === 'write', settings.asrLanguage)
  const { playback, speak, stop } = useTTS({ rate: settings.ttsSpeed, enabled: !draft.exam && settings.ttsEnabled, voice: settings.ttsVoice, engine: settings.ttsEngine })
  const email = writingTask === shortEmail.writingTask
  // Earlier story drafts kept the original in initial and the revision in text.
  const first = { subject: draft.subject ?? '', text: draft.initial ?? draft.text }
  const revising = step === 'improve' || step === 'feedback'
  const message = revising ? draft.revision ?? { ...first, text: draft.text } : first
  const { text, subject = '' } = message
  const checks = email ? shortEmail.checks : criteria
  const checkLabels = email ? ['電郵主旨清楚說明內容。', '我已寫上見面時間、地點和要帶的物品。', '我向 Sam 問好、請他回覆，並在結尾署名。']
    : ['我已寫出地點或情境。', '我的想法排列有序，讓讀者容易理解。', '我已解釋這個細節為何重要。']
  const noteLabels = ['為甚麼邀請 Sam？', '何時何地見面？', 'Sam 要帶甚麼？', '你會怎樣請 Sam 回覆？']
  const ready = Boolean(text.trim() && (!email || subject.trim()))
  const submitted = !!latest && latest.text === (email ? text : text.trim()) && (!email || latest.subject === subject)
  const count = text.trim().split(/\s+/).filter(Boolean).length
  function save(next: Draft, replaceConflict = false) {
    setDraft(next)
    try {
      if (!replaceConflict && (conflict || localStorage.getItem(recordKey) !== saved.current)) {
        sessionStorage.setItem(recovery, JSON.stringify(next))
        setConflict(true)
        return false
      }
      const raw = JSON.stringify(next)
      localStorage.setItem(recordKey, raw)
      saved.current = raw
      sessionStorage.removeItem(recovery)
      setError(undefined)
      setConflict(false)
      return true
    } catch {
      setError('draftError')
      return false
    }
  }
  function editMessage(change: Partial<WritingSubmission>) {
    if (revising) save({ ...draft, step, revision: { ...message, ...change } })
    else if (draft.initial != null) save({ ...draft, step, revision: draft.revision ?? { text: draft.text }, initial: null, ...change })
    else save({ ...draft, step, ...change })
  }
  function go(to: Step) {
    stop()
    const next = { ...draft, step: to }
    if (to === 'improve') next.revision ??= { ...first, text: draft.text }
    if (save(next)) navigate(base + '/' + to)
  }
  async function send() {
    if (!submit || sending || submitted || !ready || !save(draft)) return
    setSending(true)
    try { await submit(email ? { subject, text } : { text }) }
    catch { setError('submitError') }
    finally { setSending(false) }
  }
  const position = writingSteps.indexOf(step)
  const target = draft.custom?.target
  const notesCount = draft.notes.filter(Boolean).length
  const noteTitle = (i: number) => email ? t(shortEmail.notes[i], noteLabels[i]) : t('Plan note ', '構思筆記 ') + (i + 1)
  const backButton = <button className="study-link" onClick={() => go(writingSteps[position - 1])}>{copy('backStep')}</button>
  const starters = email ? ['Hi Sam,', 'I am writing to', 'Please bring', 'Could you'] : ['I remember', 'At first,', 'After that,', 'I felt']
  function insert(starter: string) {
    const input = field.current
    if (!input) return
    const at = input.selectionStart
    const addition = (at && !/\s/.test(text[at - 1]) ? ' ' : '') + starter + ' '
    const next = text.slice(0, at) + addition + text.slice(input.selectionEnd)
    if (next.length > input.maxLength) return
    editMessage({ text: next })
    requestAnimationFrame(() => { input.focus(); input.setSelectionRange(at + addition.length, at + addition.length) })
  }
  return <main className="student-home"><div className="portal-content study-page writing-studio" data-step={step}>
    <div className="study-heading">
      <PageLink href={back}>{submit ? copy('classwork') : copy('allWriting')}</PageLink>
      <button className="study-link" onClick={() => { if (save({ ...draft, step })) navigate(back) }}>{copy('leave')}</button>
    </div>
    <ol className="writing-steps" aria-label={t('Writing progress', '寫作進度')}>
      {writingSteps.map((name, i) => <li key={name} aria-current={name === step ? 'step' : undefined} className={i < position ? 'passed' : ''}>
        <span>{i + 1}</span>{copy(name)}</li>)}
    </ol>
      {error && <p role="alert">{copy(error)}</p>}
      {conflict && <div role="alert"><p>{copy('conflict')}</p>
        <button onClick={() => {
          saved.current = localStorage.getItem(recordKey)
          sessionStorage.removeItem(recovery)
          setDraft(readDraft(recordKey)); setConflict(false)
        }}>{copy('savedVersion')}</button> <button onClick={() => save(draft, true)}>{copy('myVersion')}</button></div>}
    {step === 'understand' && <>
      <header className="writing-brief"><span>{submit ? copy('classwork') : t('Personal practice', '個人練習')}
        {email && t(' · Short email', ' · 短電郵')}{target && ' · ' + target + t(' words', ' 詞')}</span>
        <h1>{title}</h1></header>
      <div className="writing-requirements">
        <p><strong>{copy('task')}</strong><span>{prompt}</span></p>
        <p>{t('Reader', '讀者')} · <span lang="en">{audience}</span></p>
        {rubric && <p><strong>{t('Success criteria', '完成準則')}</strong>{rubric}</p>}
        <label><input type="checkbox" checked={draft.exam} onChange={e => save({ ...draft, step, exam: e.target.checked })} /> {t('Independent writing (typing only)', '獨立寫作（只可打字）')}</label>
      </div>
      <button className="study-primary" onClick={() => go('plan')}>{copy('understood')}</button>
    </>}
    {step === 'plan' && <>
      <div><h1>{copy('planIdeas')}</h1><p>{title} · {t('A few words in English or Chinese will do.', '每格寫幾個字即可，可用中文或英文。')}</p></div>
      {draft.notes.map((note, i) => <div className="writing-note" key={i}>
        <label>{noteTitle(i)}<input value={note} maxLength={500} onChange={e => save({ ...draft, step, notes: draft.notes.map((n, j) => i === j ? e.target.value : n) })} /></label>
        {!email && i > 0 && <button aria-label={t('Move note ' + (i + 1) + ' up', '上移筆記 ' + (i + 1))} onClick={() => {
          const notes = [...draft.notes]
          ;[notes[i - 1], notes[i]] = [notes[i], notes[i - 1]]
          save({ ...draft, step, notes })
        }}>↑</button>}
      </div>)}
      <div className="study-actions"><button className="study-primary" onClick={() => go('write')}>{copy('startWriting')}</button>{backButton}</div>
    </>}
    {(step === 'write' || step === 'improve') && <div className="writing-columns">
      <section className="writing-editor">
        <h1>{title}</h1>
        {email && <label>{t('Email subject', '電郵主旨')}<input value={subject} maxLength={120} required onChange={e => editMessage({ subject: e.target.value })} /></label>}
        <div><label htmlFor="writing-body">{email ? (step === 'write' ? copy('firstEmail') : copy('revisedEmail')) : copy('storyDraft')}</label>
          <textarea id="writing-body" ref={field} rows={10} maxLength={12000} value={text} spellCheck={!draft.exam}
            onChange={e => editMessage({ text: e.target.value })} /></div>
        <div className="study-actions"><p>{count}{target && ' / ' + target} {t('words', '個英文詞')}</p>
        {!draft.exam && settings.ttsEnabled && text && <button onClick={() => playback && playback.phase !== 'unavailable' ? stop() :
          speak({ target: { kind: 'task', id: recordKey }, text, localSpeechOnly: true })}>
          {playback && playback.phase !== 'unavailable' ? copy('stopDraft') : playback?.phase === 'unavailable' ? copy('retryAudio') : copy('listenDraft')}</button>}
        {!draft.exam && playback?.phase === 'unavailable' && <p role="status">{copy('unavailableAudio')}</p>}
        {step === 'write' && stt.supported && !draft.exam && <button disabled={stt.processing} onClick={() => stt.listening ? void stt.onFinish() : stt.toggle()}>
          {stt.listening ? copy('finishDictation') : copy('dictate')}</button>}
        {step === 'write' && voiceText && !draft.exam && <><label>{t('Review dictation', '核對口述內容')}<input value={voiceText} onChange={e => setVoiceText(e.target.value)} /></label>
          <button onClick={() => { editMessage({ text: (text + ' ' + voiceText).trim().slice(0, 12000) }); setVoiceText('') }}>{copy('addDraft')}</button></>}
        </div>
        {target && <progress aria-label={t('Word target', '目標字數')} max={target} value={count} />}
      </section>
      <aside>{step === 'write' ? <>
        <details open={expanded} onToggle={e => expand(e.currentTarget.open)}>
          <summary>{copy('myPlan')}</summary>
          {draft.notes.map((n, i) => <p key={i}><strong>{noteTitle(i)}</strong>{n || t('Empty', '未填寫')}</p>)}
        </details>
        {!draft.exam && <details open={startersOpen} onToggle={e => showStarters(e.currentTarget.open)}>
          <summary>{t('Ways to begin', '句子開首')}</summary>
          <div className="study-actions">{starters.map(s => <button key={s} lang="en" onClick={() => insert(s)}>{s}</button>)}</div>
        </details>}
      </> : <>
        <h2>{t('Check three things', '檢查三件事')}</h2>
        <p>{email ? copy('inviteCheck') : copy('chooseMoment')}</p>
        {checks.map((label, i) => <label key={i}><input type="checkbox" checked={draft.checks[i]} onChange={e =>
          save({ ...draft, step, checks: draft.checks.map((c, j) => i === j ? e.target.checked : c) })} /> {t(label, checkLabels[i])}</label>)}
      </>}</aside>
      <div className="study-actions">
        {step === 'write' ? <button className="study-primary" disabled={!ready} onClick={() => go('improve')}>{draft.revision ? copy('returnRevision') : copy('haveDraft')}</button>
          : <button className="study-primary" disabled={email && !ready} onClick={() => go('feedback')}>{copy('getFeedback')}</button>}
        {backButton}
      </div>
    </div>}
    {step === 'feedback' && (!writingReadyForReview(message, email) ? <><h1>{copy('more')}</h1><p>{email ? copy('subjectReminder') : copy('detailReminder')}</p>
      <div className="study-actions"><button className="study-primary" onClick={() => go('improve')}>{copy('backDraft')}</button>{backButton}</div></> : <>
      <h1>{copy('changes')}</h1>
      <p className="writing-tip">{email ? copy('inviteCheck') : copy('chooseMoment')}</p>
      <div className="study-actions"><button className="study-primary" onClick={() => go('improve')}>{copy('editDraft')}</button>
        {submit && <button disabled={sending || submitted} onClick={() => void send()}>{submitted ? copy('submitted') : copy('submit')}</button>}
        {backButton}
      </div>
      <h2>{t('Self-review', '自我檢視')} · {title}</h2>
      {rubric && <p>{t('Success criteria', '完成準則')} · {rubric}</p>}
      <p>{t(draft.checks.filter(Boolean).length + ' of 3 self-checks marked.', '已完成 ' + draft.checks.filter(Boolean).length + ' / 3 項自我檢查。')}</p>
        <dl><dt>{copy('content')}</dt><dd>{t('Your opening', '你的開首')} · “{text.split(/[.!?。！？]/)[0].slice(0, 140)}” {email ? copy('invitationPurpose') : copy('moment')}</dd>
          <dt>{copy('language')}</dt><dd>{email ? copy('reply') : copy('verb')}</dd>
          <dt>{copy('organisation')}</dt><dd>{notesCount} {t(notesCount === 1 ? 'plan note. Did it make it into your draft?' : 'plan notes. Compare their order with your draft.', '項構思筆記。比較筆記和草稿的順序。')}</dd>
          <dt>{copy('audience')}</dt><dd>{t('Your reader is ' + audience.toLowerCase() + '. Would they need any detail explained?', '你的讀者是 ' + audience + '。有甚麼細節需要解釋？')}</dd></dl>
        <h3>{copy('first')}</h3>{email && <p>{t('Subject', '主旨')} · {first.subject}</p>}<p className="draft-text">{first.text}</p>
        <h3>{copy('current')}</h3>{email && <p>{t('Subject', '主旨')} · {subject}</p>}<p className="draft-text">{text}</p>
    </>)}
  </div></main>
}
