import { useEffect, useRef, useState } from 'react'
import type { Lang } from '../EvidenceReading/reading-api'
import { attemptsPath, titles, translate, type Attempt, type Run } from './exam-practice'

type Props = {
  lang: Lang; attempt: Attempt; busy: boolean; run: Run
  update: (attempt: Attempt) => void; back: () => void
}

function useRemaining(attempt: Attempt) {
  const [seconds, setSeconds] = useState<number>()
  useEffect(() => {
    if (!attempt.deadlineMs || attempt.status !== 'active') return
    // Every response is anchored to server time. Local wall-clock changes cannot extend a mock.
    const end = performance.now() + attempt.deadlineMs - attempt.nowMs
    const tick = () => setSeconds(Math.max(0, Math.ceil((end - performance.now()) / 1000)))
    tick()
    const timer = window.setInterval(tick, 500)
    return () => window.clearInterval(timer)
  }, [attempt])
  return seconds
}

export function MockPaper({ lang, attempt, busy, run, update, back }: Props) {
  const t = translate(lang)
  const [answers, setAnswers] = useState(attempt.answers)
  const [question, setQuestion] = useState(() => {
    const next = attempt.answers.findIndex(value => !value.trim())
    return next < 0 ? attempt.questions.length - 1 : next
  })
  const navigator = useRef<HTMLElement>(null)
  function jump(index: number) {
    setQuestion(index)
    navigator.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
    navigator.current?.querySelectorAll('button')[index]?.focus({ preventScroll: true })
  }
  const [saved, setSaved] = useState(false)
  const [hint, setHint] = useState('')
  const [transcript, setTranscript] = useState('')
  const [segment, setSegment] = useState(0)
  const [lastPart, setLastPart] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const seconds = useRemaining(attempt)
  const path = attemptsPath + attempt.id
  const finished = attempt.status !== 'active'
  const timedOut = Boolean(attempt.deadlineMs && seconds === 0)
  const locked = busy || finished || timedOut
  const listening = attempt.paper === 'listening'
  const outcome = {
    correct: t('Correct', '答對了'), retry: t('Review this choice', '再看看這個選擇'),
    'self-review': t('Self-review', '自行核對'), unanswered: t('Unanswered', '未作答'),
  }
  useEffect(() => {
    heading.current?.focus()
    window.speechSynthesis?.cancel()
    return () => window.speechSynthesis?.cancel()
  }, [attempt.status])
  useEffect(() => {
    if (!finished && timedOut) run(async call => update(await call<Attempt>(path)))
  }, [finished, timedOut, path, run, update])
  function answer(index: number, value: string) {
    setAnswers(previous => previous.map((old, i) => i === index ? value : old))
    setSaved(false)
  }
  function send(action: 'save' | 'submit', leave = false) {
    run(async call => {
      setSaved(false)
      const current = await call<Attempt>(path, { action, expectedVersion: attempt.version, answers })
      setAnswers(current.answers)
      update(current)
      setSaved(action === 'save')
      if (leave) back()
    })
  }
  function listen(index: number) {
    run(async call => {
      const data = await call<{ segments: string[] }>(path, { action: 'listen', expectedVersion: attempt.version })
      setSegment(index)
      setLastPart(index + 1 === data.segments.length)
      const text = listening ? data.segments[index] : data.segments.join(' ')
      const voice = window.speechSynthesis?.getVoices().find(v => v.localService && /^en(-|$)/i.test(v.lang))
      setTranscript('')
      if (!voice || typeof SpeechSynthesisUtterance !== 'function') { setTranscript(text); return }
      window.speechSynthesis.cancel()
      const speech = new SpeechSynthesisUtterance(text)
      speech.voice = voice
      speech.lang = voice.lang
      speech.rate = .9
      speech.onerror = event => { if (!['interrupted', 'canceled'].includes(event.error)) setTranscript(text) }
      window.speechSynthesis.speak(speech)
    })
  }
  const responses = finished ? attempt.answers : answers
  const answered = responses.filter(value => value.trim()).length
  const total = attempt.questions.length
  const split = attempt.mode !== 'drill' && attempt.questions.some(q => q.passage)
  return <article className={'exam-sheet' + (split ? ' exam-reading' : '')}>
    <header className="exam-actions">
      <h1 ref={heading} tabIndex={-1}>{titles(t)[attempt.paper]}</h1>
      {!finished && (attempt.deadlineMs ? <span className="exam-clock" role="timer">
        {t('Time left', '剩餘時間')} · {Math.floor((seconds ?? 0) / 60)}:{String((seconds ?? 0) % 60).padStart(2, '0')}
      </span> : <span>{t('No timer', '不限時')}</span>)}
    </header>
    {finished ? <div className="exam-note" role="status">
      <h3>{t('This attempt only', '只顯示本次表現')}</h3>
      {attempt.status === 'expired' && <p>{t('Time is up. Only your saved work is shown.', '時間到了。只顯示已儲存的作答。')}</p>}
      <p>{t('Writing and speaking are for self-review. There is no exam grade.', '寫作和口述由你自行核對。練習不會換算考試等級。')}</p>
    </div> : <>
      {attempt.mode !== 'drill' && <p>{t('Work independently. Reading aloud, hints, dictation and spelling help are off.',
        '請獨立完成。朗讀、提示、語音輸入及拼寫輔助已關閉。')}</p>}
      <p>{attempt.minutes ? t('Save as you go. The clock keeps running if you leave. Only saved work counts when time runs out.',
        '請隨時儲存。離開後計時會繼續，時間到時只保留已儲存的作答。')
        : t('Save before leaving to continue on another device.', '離開前請儲存，方便在其他裝置繼續。')}</p>
      {attempt.allowedTools.length > 0 && <div className="exam-actions">
        {attempt.allowedTools.includes('listen') && <>
          <button disabled={locked} onClick={() => listen(0)}>{listening ? t('Play part 1', '播放第 1 段') : t('Read aloud', '朗讀')}</button>
          {listening && <button disabled={locked} onClick={() => listen(1)}>{t('Play part 2', '播放第 2 段')}</button>}
        </>}
        {attempt.allowedTools.includes('chinese') && <button disabled={locked} onClick={() => run(async call => {
          const help = await call<{ hint: string }>(path, { action: 'chinese', expectedVersion: attempt.version })
          setHint(help.hint)
        })}>{t('Chinese hint', '中文提示')}</button>}
      </div>}
      {transcript && <div className="exam-note" role="status">
        <p>{t('No local English voice is available. Read this part instead.', '未能使用本機英語語音，請閱讀這一段。')}</p>
        <p lang="en">{listening && (segment + 1) + (lastPart ? ' / 2 · ' : ' · ')}{transcript}</p>
      </div>}
      {hint && <p className="exam-note" role="status" lang="zh-Hant">{hint}</p>}
    </>}
    <div className="exam-meter" role="progressbar" aria-label={t('Questions answered', '已作答題數')}
      aria-valuemin={0} aria-valuemax={total} aria-valuenow={answered}>
      {responses.map((value, i) => <span key={i} className={value.trim() ? 'answered' : undefined} />)}
      <strong>{t('Answered', '已作答')} {answered} / {total}</strong>
    </div>
    {!finished && total > 1 && <nav ref={navigator} className="exam-question-nav" aria-label={t('Questions', '題目')}>
      {attempt.questions.map((_, i) => <button key={i} aria-current={question === i ? 'step' : undefined}
        onClick={() => jump(i)}>{t('Question ' + (i + 1), '第 ' + (i + 1) + ' 題')}</button>)}
    </nav>}
    <div className="exam-questions">
      {attempt.questions.map((q, i) => {
        if (!finished && question !== i) return null
        const passage = q.passage || (!finished && q.kind === 'choice' && attempt.questions.slice(0, i).reverse().find(item => item.passage)?.passage)
        const response = responses[i]
        const result = attempt.results?.[i]
        return <section key={i} className={'exam-question exam-' + q.kind}>
          {passage && <p className="exam-passage" lang="en">{passage}</p>}
          <div className="exam-response">
            <fieldset disabled={locked}>
              <legend lang="en">{i + 1}. {q.prompt}</legend>
              {q.choices?.map((choice, n) => <label key={n} lang="en" className="exam-pick">
                <input type="radio" name={'question-' + i} checked={response === 'abc'[n]}
                  onChange={() => answer(i, 'abc'[n])} />{choice}
              </label>)}
              {q.kind === 'writing' && <label>{t('Your response', '你的回應')}
                <textarea lang="en" rows={7} maxLength={3000} autoComplete="off" autoCorrect="off"
                  autoCapitalize="off" spellCheck={false} value={response} onChange={event => answer(i, event.target.value)} />
              </label>}
              {q.kind === 'speaking' && <>
                <p>{t('Speak aloud in your own time. Nothing is recorded.', '按自己的節奏說出來。練習不會錄音。')}</p>
                <label className="exam-pick"><input type="checkbox" checked={response === 'tried'}
                  onChange={event => answer(i, event.target.checked ? 'tried' : '')} />{t('I tried it aloud', '我已試過說出來')}</label>
              </>}
            </fieldset>
            {result && <div className="exam-note"><strong>{outcome[result.outcome]}</strong>
              <p lang="en">{result.feedback}</p></div>}
          </div>
        </section>
      })}
    </div>
    {saved && !finished && <p role="status">{t('Progress saved.', '已儲存進度。')}</p>}
    {!finished && <div className="exam-actions">
      {question < total - 1 ? <button className="pilot-primary" onClick={() => jump(question + 1)}>{t('Next question', '下一題')}</button> : <>
      {answered < total && <p>{t('Unanswered questions', '未作答題目')} · {answers.flatMap((value, i) => value.trim() ? [] : [i + 1]).join(', ')}</p>}
      <button className="pilot-primary" disabled={locked || answers.some(value => !value.trim())}
        onClick={() => send('submit')}>{t('Submit practice', '提交練習')}</button></>}
      <button disabled={locked} onClick={() => send('save')}>{t('Save progress', '儲存進度')}</button>
      <button disabled={locked} onClick={() => send('save', true)}>{t('Save and leave', '儲存並離開')}</button>
    </div>}
    {finished && <button disabled={busy} onClick={back}>{t('Back to practice', '返回練習')}</button>}
  </article>
}
