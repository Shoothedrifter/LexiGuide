import { useEffect, useState } from 'react'
import { readingLessons } from '../../lib/reading-lessons'
import { ReleasedAnswers, TeacherReadingRelease, type ReleaseState, type SharedReport } from '../Student/TeacherReadingRelease'
import { apiRequest, currentAttempt, recentLesson, levelName, ReadingError, request, type CheckResult, type Lang, type Level, type Reading, type ReadingEvent, type Report } from './reading-api'

function CheckSummary({ check, title, lang }: { check: CheckResult; title: string; lang: Lang }) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const status = {
    'not-started': t('Not started.', '尚未開始。'),
    'in-progress': t('Opened. Waiting for a first choice.', '已開啟，等候首次選句。'),
    skipped: t('Left before choosing evidence or requesting help. Excluded from the score.', '選句或求助前已離開，本題列為缺測。'),
    correct: t('The first independent choice matched the evidence.', '首次獨立選句正確。'),
    incorrect: t('The first independent choice missed the evidence.', '首次獨立選句未能找出證據。'),
    assisted: check.transfer === 'before-pick' ? t('Switched to guided practice before the first choice.', '首次選句前已轉用引導練習。')
      : t('Switched to guided practice after the first choice.', '首次選句後轉用引導練習。'),
  }[check.status]
  return <section className="check-summary"><h2>{t('Independent check','獨立練習')} · {title}</h2>
    <p>{status}</p>
    {check.denominator > 0 && <p><strong>{check.numerator} / {check.denominator}</strong> · {t('First choice correct without assistance', '全程無輔助並首次選對')}</p>}
  </section>
}

type FullReport = Report & { teacherRelease?: ReleaseState }

export function TeacherReport({ token, lang, pilot, round }: {
  token: string; lang: Lang; pilot?: "guardian" | "teacher" | "student"; round?: boolean
}) {
  const [current, setReport] = useState<FullReport | SharedReport | null>(null)
  const report = current && 'events' in current ? current : null
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let version = -1
    let support = ''
    let key = token
    setReport(null)
    setError('')
    async function watch() {
      try {
        if (!key && !pilot) {
          const lesson = recentLesson()
          const session = await request<Reading>('open', { attempt: currentAttempt(lesson), pack: lesson.pack }, controller.signal)
          key = session.report
          if (!controller.signal.aborted) window.history.replaceState(null, '', '#city-report/' + key)
        }
        const path = pilot ? '/api/pilot/attempts/' + encodeURIComponent(key) + '/report'
          : '/api/evidence-reading/reports/' + encodeURIComponent(key)
        const update = await apiRequest<FullReport | SharedReport | {version: number}>(path + '?after=' + version + support, undefined, controller.signal)
        if (controller.signal.aborted) return
        if ('events' in update || 'approvedAnswers' in update) {
          setReport(update)
          version = update.version
          support = update.support ? '&support=' + encodeURIComponent(update.support) : ''
        }
        setError('')
        timer = setTimeout(watch, 20)
      } catch (e) {
        if (controller.signal.aborted) return
        if (pilot) { setReport(null); version = -1 }
        setError(e instanceof Error ? e.message : 'Connection interrupted.')
        if (!(e instanceof ReadingError && [401, 403, 404].includes(e.status))) timer = setTimeout(watch, 3000)
      }
    }
    void watch()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [token, pilot, retry])
  if (current && 'approvedAnswers' in current) {
    return <main className="lesson-wrap">
      <div className="lesson-heading"><h1 lang="en">{current.title}</h1>
        <span role="status" className="report-status">{t('Shared version ', '分享版本 ')}{current.version}</span>
      </div>
      <section className="report-log">
        <h2>{t('Shared answers', '已分享的作答')}</h2>
        <ReleasedAnswers answers={current.approvedAnswers} lang={lang} />
      </section>
    </main>
  }
  const events = report?.events ?? []
  const picks = events.filter(e => e.action === 'pick')
  const practice = events.filter(e => report && e.question < report.practiceTotal)
  const practicePicks = practice.filter(e => e.action === 'pick')
  const firstPicks = practicePicks.filter((e, i) => practicePicks.findIndex(p => p.question === e.question) === i)
  const previews = report?.previews ?? practice.flatMap(e => e.offeredOn === undefined ? [] : [{ question: e.offeredOn, after: e.seq }])
  const unhinted = firstPicks.filter(p => p.outcome === 'matched' &&
    !previews.some(view => view.question === p.question && view.after < p.seq) && !practice.some(e =>
    e.seq < p.seq && (e.offeredOn === p.question || (e.question === p.question && e.action === 'hint'))))
  const referred = events.find(e => e.outcome === 'review' || e.outcome === 'skipped')
  const wrong = picks.find(e => e.outcome === 'retry')
  const hint = events.find(e => e.action === 'hint')
  const asked = practice.find(e => e.action === 'clarify')
  const example = referred ?? wrong ?? hint ?? asked
  const nextStep = referred ? t('Read the flagged response together. Ask which words support the learner’s thinking.','一起重看待覆核的作答，請學生指出支持想法的詞。')
    : wrong ? t('Compare the first choice with the question. Ask which words make one sentence a closer match.','把首次選句與問題比較，請學生指出哪個詞令證據更貼切。')
    : hint ? t('Ask which clue helped, then try a similar question with one fewer hint.','問哪個線索有幫助，再用少一個提示試一道相近的題目。')
    : asked ? t('Ask the learner to restate the question and describe the next step.', '請學生用自己的話重述題意，再說說下一步怎樣做。')
    : picks.length || events.some(e => e.action === 'use-help') ? t('Invite the learner to explain another choice in their own words.','請學生用自己的話解釋另一個選擇。')
    : t('Start the story in the student view. The first action will appear here.','在學生頁開始閱讀，第一次作答會出現在這裏。')

  function entry(e: ReadingEvent) {
    if (['accept', 'keep', 'undo', 'more', 'less'].includes(e.action)) {
      const [from, to] = e.outcome.split('>').map(n => levelName[Number(n) as Level][lang])
      if (e.action === 'keep') return t('Kept ', '保持') + from + t(' when offered ', '，曾獲建議轉用') + to
      const label = e.action === 'accept' ? t('Accepted suggestion', '接受建議')
        : e.action === 'undo' ? t('Restored previous level', '恢復之前的級別') : t('Changed support', '主動調整支援')
      return label + ' · ' + from + ' → ' + to
    }
    if (e.action === 'start-check') return t('Started the independent check','開始獨立練習')
    if (e.action === 'skip-check') return t('Left the check','離開獨立練習')
    if (e.action === 'use-help') return t('Switched to guided practice','轉用引導練習')
    if (e.action === 'pause-choice') {
      const step = e.outcome === 'reason' ? t('Explaining', '寫解釋') : t('Choosing evidence', '選取證據')
      return step + ' · ' + (e.value === 'thinking' ? t('Kept thinking', '繼續思考') : t('Asked Pip for help', '請 Pip 幫忙'))
    }
    if (e.action === 'clarify') {
      if (e.value === 'question') return t('Asked to rephrase the question', '要求換句話說明題意')
      if (e.value === 'word') return t('Asked for word meanings', '要求查看詞義')
      return t('Asked about the next step', '詢問下一步怎樣做')
    }
    if (e.action === 'gloss') {
      const term = readingLessons.find(lesson => lesson.pack === report?.pack)?.glosses[e.value]?.term
      return term ? t('Looked up', '查詞') + ' · ' + term : t('Looked up a word', '查看詞義')
    }
    if (e.action === 'listen') return t('Requested read-aloud','要求朗讀')
    if (e.action === 'translate') return t('Opened the Chinese question','開啟中文題目')
    if (e.action === 'frame') return t('Opened a sentence frame','開啟句式支架')
    if (e.action === 'hint') return t('Requested hint ', '索取提示 ') + e.outcome
    if (e.action === 'pick') return e.outcome === 'matched' ? t('Found supporting evidence','找到支持答案的證據') : t('Tried a sentence','嘗試選句')
    if (e.action === 'reason') {
      if (e.outcome === 'accepted') return t('Explanation matched the demo rubric','解釋符合示範準則')
      if (e.outcome === 'review') return t('Explanation saved for teacher review','解釋已交老師覆核')
      return t('Tried an explanation','嘗試解釋')
    }
    if (e.action === 'skip') return t('Asked for teacher follow-up','請老師跟進')
    if (e.question === report?.practiceTotal) return t('Finished the check','完成獨立練習')
    return e.question + 1 === report?.practiceTotal ? t('Finished the reading','完成閱讀') : t('Moved to the next question','進入下一題')
  }

  return <main className="lesson-wrap">
    <div className="lesson-heading"><div><p className="lesson-kicker">{pilot ? (pilot === 'guardian' ? t('Shared reading report','已分享的閱讀報告') : t('Reading report','閱讀報告')) : t('Teacher report · Demo learner','教師報告 · 示範學生')}</p><h1 lang={report ? 'en' : undefined}>{report?.title ?? t('Reading report', '閱讀報告')}</h1></div>
      <span role="status" className="report-status">{error ? t('Updates paused','更新暫停') : report ? (pilot === 'guardian' ? t('Shared version ','分享版本 ') + report.version : t('● Live report','● 即時報告')) : t('Connecting…','連線中…')}</span></div>
    {error && <div role="alert" className="reading-issue">{t(error, '報告可能已撤回或連線中斷，請重新連線。')} <button onClick={() => setRetry(v => v + 1)}>{t('Reconnect','重新連線')}</button></div>}
    {report && <>
      {(!round || pilot !== 'student') && <section className="teach-next"><h2>{t('What to teach next','下一步教甚麼')}</h2><p>{nextStep}</p>
        {example && <a href={'#event-' + example.seq} onClick={e => { e.preventDefault(); document.getElementById('event-' + example.seq)?.focus() }}>
          {example.question === report.practiceTotal ? t('See the independent check','查看獨立練習記錄') : t('See the observation for question ','查看作答記錄，問題 ') + (example.question + 1)} ↓</a>}</section>}
      <div className="report-stats">
        <div><strong>{unhinted.length} / {firstPicks.length}</strong><span>{t('Practice first picks correct without a hint','練習中未見提示而首次選對')}</span></div>
        <div><strong>{practice.filter(e => e.action === 'hint').length}</strong><span>{t('Practice hints requested','練習中已取提示')}</span></div>
        <div><strong>{previews.filter(p => p.question < report.practiceTotal).length}</strong><span>{t('Automatic previews','自動預覽')}</span></div>
        <div><strong>{practicePicks.length - firstPicks.length}</strong><span>{t('Practice evidence retries','練習中重新選句次數')}</span></div>
      </div>
      {report.checkTitle && <CheckSummary check={report.check} title={report.checkTitle} lang={lang}/>}
      <section className="report-log"><h2>{t('Reading process','閱讀過程')}</h2>
        {events.length === 0 && <p>{t('Waiting for the first sentence choice or hint.','等候學生選句或索取提示。')}</p>}
        {report.questions.map((question, index) => {
          const rows = events.filter(e => e.question === index)
          if (!rows.length) return null
          return <section key={index} className="report-question"><h3>{index === report.practiceTotal ? report.checkTitle : t('Question','問題') + ' ' + (index + 1)} · <span lang={index === report.practiceTotal || !question.zh || lang === 'en' ? 'en' : 'zh-Hant'}>
            {index === report.practiceTotal ? question.en : question[lang] ?? question.en}</span></h3><ol>
            {rows.map(e => <li key={e.seq} id={'event-' + e.seq} tabIndex={-1}>
              <time dateTime={e.at}>{new Date(e.at).toLocaleTimeString(lang === 'en' ? 'en-GB' : 'zh-HK', {hour:'2-digit', minute:'2-digit', second:'2-digit'})}</time>
              <div><strong>{entry(e)}</strong>
                {e.suggestion && <p>{t('Suggested ', '建議轉用') + levelName[e.suggestion.target][lang]} · {e.suggestion.reason === 'two-successes'
                  ? t('Two first-choice successes with explanations','連續兩題首次選對並完成解釋')
                  : t('Repeated attempts or hint requests','多次嘗試或求助')}</p>}
                {e.offeredOn !== undefined && <p>{t('Hint 1 offered automatically','已自動提供提示 1')} · {e.offeredOn === report.practiceTotal ? report.checkTitle : t('Question ', '問題 ') + (e.offeredOn + 1)}</p>}
                {(e.action === 'pick' || e.action === 'gloss') && <p lang="en">{report.sentences.find(s => s.id === e.value)?.text}</p>}
                {e.action === 'reason' && <p dir="auto" lang="">{e.value}</p>}</div>
            </li>)}</ol></section>
        })}
      </section>
      {round && pilot === 'teacher' && report.teacherRelease &&
        <TeacherReadingRelease key={report.teacherRelease.reviewToken} attempt={token} lang={lang}
          version={report.version} release={report.teacherRelease} />}
    </>}
  </main>
}
