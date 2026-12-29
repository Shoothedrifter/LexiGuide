import { useEffect, useRef, useState } from 'react'
import { currentAttempt, rememberCityCompletion, ReadingError, request, type Action, type Command, type Lang, type Reading } from './reading-api'
import { useSTT } from '../../hooks/useSTT'
import { loadSettings } from '../../lib/store'

export function StudentReading({ lang }: { lang: Lang }) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const [attempt, setAttempt] = useState(currentAttempt)
  const [reading, setReading] = useState<Reading | null>(null)
  const [selected, setSelected] = useState('')
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const pending = useRef<Command | null>(null)
  const locked = useRef(false)
  const retryNotice = useRef<HTMLParagraphElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const draftKey = 'lexiguide.city.draft.' + attempt + '.' + (reading?.index ?? 0)
  const settings = loadSettings()
  const stt = useSTT(text => setDraft(previous => (previous + ' ' + text).trim().slice(0, 500)),
    settings.voiceInputEnabled && reading?.stage === 'reason', settings.asrLanguage)
  useEffect(() => {
    const controller = new AbortController()
    setBusy(true)
    request<Reading>('open', { attempt }, controller.signal).then(snapshot => {
      if (controller.signal.aborted) return
      setReading(snapshot)
      setDraft(sessionStorage.getItem('lexiguide.city.draft.' + attempt + '.' + snapshot.index) ?? snapshot.reason)
      setSelected('')
      setError('')
    }).catch(e => { if (!controller.signal.aborted) setError(e.message) })
      .finally(() => { if (!controller.signal.aborted) setBusy(false) })
    return () => controller.abort()
  }, [attempt, reload])
  useEffect(() => { heading.current?.focus() }, [reading?.index, reading?.stage])
  useEffect(() => {
    if (reading?.outcome === 'retry') retryNotice.current?.focus()
    if (reading?.completedAt) rememberCityCompletion(attempt, reading.completedAt)
  }, [attempt, reading])
  useEffect(() => {
    if (reading?.stage === 'reason') sessionStorage.setItem(draftKey, draft)
  }, [draftKey, draft, reading?.stage])

  async function submit(action: Action, value = '') {
    if (!reading || locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    const command = pending.current ?? { action, value, requestId: crypto.randomUUID(), version: reading.version }
    pending.current = command
    try {
      const updated = await request<Reading>(encodeURIComponent(attempt) + '/actions', command)
      pending.current = null
      setReading(updated)
      setSelected('')
      if (updated.stage !== 'reason') {
        sessionStorage.removeItem(draftKey)
        setDraft('')
      }
    } catch (e) {
      if (e instanceof ReadingError && [400, 404, 409].includes(e.status)) {
        pending.current = null
        setReload(n => n + 1)
      } else {
        setError(e instanceof Error ? e.message : 'Connection lost.')
      }
    } finally {
      locked.current = false
      setBusy(false)
    }
  }

  const retry = () => pending.current ? void submit(pending.current.action, pending.current.value) : setReload(n => n + 1)
  const blocked = busy || Boolean(pending.current)
  const issue = error && <div role="alert" className="reading-issue">{error} <button onClick={retry} disabled={busy}>{t('Try again','重試')}</button></div>
  if (!reading) return <main className="lesson-wrap">{issue || <p role="status">{t('Opening the story…','正在開啟故事…')}</p>}</main>
  const teacherLink = '#city-report/' + reading.report
  if (reading.stage === 'done') return <main className="lesson-wrap">
    <section className="lesson-finish">
      <p>{t('Reading complete','閱讀完成')}</p>
      <h1 tabIndex={-1} ref={heading}>{reading.title}</h1>
      <p>{t('Your evidence, hints and explanations are in the report.','你所選的證據、提示和解釋已記錄在報告內。')}</p>
      <div className="lesson-actions"><a className="lesson-cta" href={teacherLink}>{t('View the report','查看報告')}</a>
        <button onClick={() => { setReading(null); setAttempt(currentAttempt(true)) }}>{t('Start a new reading','重新閱讀')}</button></div>
    </section></main>

  const picking = reading.stage === 'evidence'
  const paragraphs = [...new Set(reading.sentences.map(s => s.paragraph))]
  const lastPick = reading.picks.at(-1)
  const chosenText = reading.sentences.find(s => s.id === lastPick?.id)?.text
  return <main className="lesson-wrap">
    <div className="lesson-heading">
      <div><p className="lesson-kicker">{t('English reading','英語閱讀')}</p><h1>{reading.title}</h1></div>
      <a href={teacherLink} target="_blank" rel="noreferrer">{t('Open live teacher report ↗','另開即時教師報告 ↗')}</a>
    </div>
    {issue}
    <div className="lesson-columns">
      <section className="question-card" aria-labelledby="reading-question">
        <div className="question-progress"><span>{t('Question','問題')} {reading.index + 1} / {reading.total}</span>
          <span className="question-dots" aria-hidden="true">{Array.from({ length: reading.total }, (_, i) => <i key={i} data-current={i <= reading.index} />)}</span></div>
        <h2 ref={heading} tabIndex={-1} id="reading-question">{reading.question?.[lang]}</h2>
        {picking && <>
          <p>{t('Choose a sentence in the story, then check your evidence.','在故事中選一句，再核對證據。')}</p>
          <a className="passage-jump" href="#passage-choices" onClick={e => {e.preventDefault(); document.querySelector<HTMLInputElement>('.passage input')?.focus()}}>{t('Go to the sentences ↓','跳到可選句子 ↓')}</a>
          {reading.outcome === 'retry' && <p className="lesson-note" role="status" ref={retryNotice} tabIndex={-1}>{t('Try another sentence. What part of the question does it explain?','試選另一句。它能解釋問題的哪一部分？')}</p>}
          {reading.hints.length > 0 && <ol className="lesson-hints" aria-live="polite">{reading.hints.map((hint, i) => <li key={i}>{hint[lang]}</li>)}</ol>}
          <div className="lesson-actions"><button className="lesson-cta" disabled={blocked || !selected} onClick={() => void submit('pick', selected)}>{t('Check my evidence','核對證據')}</button>
            {reading.hints.length < reading.hintLimit && <button disabled={blocked} onClick={() => void submit('hint')}>{reading.hints.length ? t('Next hint','下一個提示') : t('Get a hint','取提示')}</button>}</div>
          {reading.picks.length >= 2 && <button className="lesson-link" disabled={blocked} onClick={() => void submit('skip')}>{t('Ask my teacher and move on','請老師跟進並繼續')}</button>}
        </>}
        {!picking && lastPick?.matched && chosenText && <blockquote>{chosenText}</blockquote>}
        {reading.stage === 'reason' && <form onSubmit={e => {e.preventDefault(); if (draft.trim()) void submit('reason', draft.trim())}}>
          <label htmlFor="reading-reason">{t('Why does this sentence support your answer?','為甚麼這句話能支持你的答案？')}</label>
          {reading.outcome === 'revise' && <p role="status" className="lesson-note">{t('Try connecting one word in the sentence to the question. Your teacher can review your next explanation.','試把句中一個詞與問題連起來。老師可以跟進你下一次的解釋。')}</p>}
          <textarea id="reading-reason" value={draft} onChange={e => setDraft(e.target.value)} maxLength={500} rows={3} disabled={blocked}/>
          <div className="lesson-actions"><button className="lesson-cta" disabled={blocked || !draft.trim() || stt.listening || stt.processing}>{t('Submit explanation','提交解釋')}</button>
          {settings.voiceInputEnabled && stt.supported && <button type="button" disabled={blocked || stt.processing} onClick={() => stt.listening ? void stt.onFinish() : stt.toggle()}>
            {stt.listening ? t('Finish recording','結束錄音') : stt.processing ? t('Transcribing…','正在轉寫…') : t('Dictate a draft','口述草稿')}</button>}</div>
        </form>}
        {reading.stage === 'resolved' && <><p role="status">{reading.outcome === 'accepted'
          ? t('You connected the evidence to your answer.','你已用證據說明答案。')
          : t('Saved for your teacher to review. You can continue.','已記錄，老師可稍後跟進。你可以繼續。')}</p>
          <button className="lesson-cta" disabled={blocked} onClick={() => void submit('next')}>{reading.index + 1 === reading.total ? t('Finish reading','完成閱讀') : t('Next question','下一題')}</button></>}
      </section>
      <section className="passage" id="passage-choices" aria-label={t('Story sentences','故事句子')}>
        <h2>{t('The story','故事原文')}</h2>
        <fieldset disabled={!picking || blocked}><legend className="visually-hidden">{t('Choose your evidence','選取證據')}</legend>
          {paragraphs.map(p => <div className="story-paragraph" key={p}><h3>{t('Paragraph','段落')} {p}</h3>
            {reading.sentences.filter(s => s.paragraph === p).map(s =>
              <label className="story-sentence" data-selected={(selected || (!picking ? lastPick?.id : '')) === s.id} key={s.id}>
                <input type="radio" name="evidence" value={s.id} checked={(picking ? selected : lastPick?.id) === s.id} onChange={() => setSelected(s.id)} />
                <span lang="en">{s.text}</span></label>)}</div>)}
        </fieldset>
        {picking && <button className="lesson-cta" disabled={blocked || !selected} onClick={() => void submit('pick', selected)}>{t('Submit selected sentence','提交所選句子')}</button>}
      </section>
    </div>
  </main>
}
