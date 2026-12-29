import { useEffect, useState } from 'react'
import { currentAttempt, ReadingError, request, type Lang, type Reading, type ReadingEvent, type Report } from './reading-api'

export function TeacherReport({ token, lang }: { token: string; lang: Lang }) {
  const [report, setReport] = useState<Report | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let version = -1
    let key = token
    setReport(null)
    setError('')
    async function watch() {
      try {
        if (!key) {
          const session = await request<Reading>('open', { attempt: currentAttempt() }, controller.signal)
          key = session.report
          if (!controller.signal.aborted) window.history.replaceState(null, '', '#city-report/' + key)
        }
        const update = await request<Report | {version: number}>('reports/' + encodeURIComponent(key) + '?after=' + version, undefined, controller.signal)
        if (controller.signal.aborted) return
        if ('events' in update) { setReport(update); version = update.version }
        setError('')
        timer = setTimeout(watch, 20)
      } catch (e) {
        if (controller.signal.aborted) return
        setError(e instanceof Error ? e.message : 'Connection interrupted.')
        if (!(e instanceof ReadingError && e.status === 404)) timer = setTimeout(watch, 3000)
      }
    }
    void watch()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [token, retry])
  const events = report?.events ?? []
  const picks = events.filter(e => e.action === 'pick')
  const firstPicks = picks.filter((e, i) => picks.findIndex(p => p.question === e.question) === i)
  const independent = firstPicks.filter(p => p.outcome === 'matched' && !events.some(e => e.question === p.question && e.action === 'hint' && e.seq < p.seq))
  const referred = events.find(e => e.outcome === 'review' || e.outcome === 'skipped')
  const wrong = picks.find(e => e.outcome === 'retry')
  const hint = events.find(e => e.action === 'hint')
  const example = referred ?? wrong ?? hint
  const nextStep = referred ? t('Read the flagged response together. Ask which words support the learner’s thinking.','一起重看待覆核的作答，請學生指出支持想法的詞。')
    : wrong ? t('Compare the first choice with the question. Ask which words make one sentence a closer match.','把首次選句與問題比較，請學生指出哪個詞令證據更貼切。')
    : hint ? t('Ask which clue helped, then try a similar question with one fewer hint.','問哪個線索有幫助，再用少一個提示試一道相近的題目。')
    : firstPicks.length ? t('Invite the learner to explain another choice in their own words.','請學生用自己的話解釋另一個選擇。')
    : t('Start the story in the student view. The first action will appear here.','在學生頁開始閱讀，第一次作答會出現在這裏。')

  function entry(e: ReadingEvent) {
    if (e.action === 'hint') return t('Requested hint ', '索取提示 ') + e.outcome
    if (e.action === 'pick') return e.outcome === 'matched' ? t('Found supporting evidence','找到支持答案的證據') : t('Tried a sentence','嘗試選句')
    if (e.action === 'reason') {
      if (e.outcome === 'accepted') return t('Explanation matched the demo rubric','解釋符合示範準則')
      if (e.outcome === 'review') return t('Explanation saved for teacher review','解釋已交老師覆核')
      return t('Tried an explanation','嘗試解釋')
    }
    if (e.action === 'skip') return t('Asked for teacher follow-up','請老師跟進')
    return e.question + 1 === report?.questions.length ? t('Finished the reading','完成閱讀') : t('Moved to the next question','進入下一題')
  }

  return <main className="lesson-wrap">
    <div className="lesson-heading"><div><p className="lesson-kicker">{t('Teacher report · Demo learner','教師報告 · 示範學生')}</p><h1>A New City</h1></div>
      <span role="status" className="report-status">{error ? t('Updates paused','更新暫停') : report ? t('● Live report','● 即時報告') : t('Connecting…','連線中…')}</span></div>
    {error && <div role="alert" className="reading-issue">{error} <button onClick={() => setRetry(v => v + 1)}>{t('Reconnect','重新連線')}</button></div>}
    {report && <>
      <section className="teach-next"><h2>{t('What to teach next','下一步教甚麼')}</h2><p>{nextStep}</p>
        {example && <a href={'#event-' + example.seq} onClick={e => { e.preventDefault(); document.getElementById('event-' + example.seq)?.focus() }}>
          {t('See the observation for question ','查看作答記錄，問題 ')}{example.question + 1} ↓</a>}</section>
      <div className="report-stats">
        <div><strong>{independent.length} / {firstPicks.length}</strong><span>{t('First pick correct without a hint','未取提示而首次選對')}</span></div>
        <div><strong>{events.filter(e => e.action === 'hint').length}</strong><span>{t('Hints requested','已取提示')}</span></div>
        <div><strong>{picks.length - firstPicks.length}</strong><span>{t('Evidence retries','重新選句次數')}</span></div>
      </div>
      <section className="report-log"><h2>{t('Reading process','閱讀過程')}</h2>
        {events.length === 0 && <p>{t('Waiting for the first sentence choice or hint.','等候學生選句或索取提示。')}</p>}
        {report.questions.map((question, index) => {
          const rows = events.filter(e => e.question === index)
          if (!rows.length) return null
          return <section key={index} className="report-question"><h3>{t('Question','問題')} {index + 1} · {question[lang]}</h3><ol>
            {rows.map(e => <li key={e.seq} id={'event-' + e.seq} tabIndex={-1}>
              <time dateTime={e.at}>{new Date(e.at).toLocaleTimeString(lang === 'en' ? 'en-GB' : 'zh-HK', {hour:'2-digit', minute:'2-digit', second:'2-digit'})}</time>
              <div><strong>{entry(e)}</strong>
                {e.action === 'pick' && <p lang="en">{report.sentences.find(s => s.id === e.value)?.text}</p>}
                {e.action === 'reason' && <p>{e.value}</p>}</div>
            </li>)}</ol></section>
        })}
      </section>
    </>}
  </main>
}
