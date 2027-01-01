import { useEffect, useState } from 'react'
import { useLocale } from '../../lib/locale'
import { existingAttempt, recentLesson, lastCompletion, levelName, request, type Reading } from '../EvidenceReading/reading-api'
import { dayAfter } from '../../lib/word-packs'
import { readingLessons } from '../../lib/reading-lessons'
import { loadSessions, type Student } from '../../lib/store'
import { MeTabs, StoryAward } from './MePages'
import { PageLink } from './StudentNav'

export type Detail = 'habits' | 'trophies' | 'mood'

function Habits() {
  const { lang, t } = useLocale()
  const lesson = recentLesson()
  const attempt = existingAttempt(lesson)
  const [reading, setReading] = useState<Reading | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!attempt) return
    const controller = new AbortController()
    request<Reading>('open', { attempt, pack: lesson.pack }, controller.signal).then(data => {
      if (!controller.signal.aborted) setReading(data)
    }).catch(e => { if (!controller.signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [attempt, lesson])
  return <section className="me-stack">
    <div><h2>{t('How I learn', '我的學習方式')}</h2>
      <p>{t('Based on your most recent reading.', '根據你最近一次的閱讀紀錄。')}</p></div>
    {reading ? <>
      <div className="me-answer"><h3 lang="en">{lesson.title}</h3>
        <span>{t('Current reading support', '目前的閱讀支援')} · <strong>{levelName[reading.help.level][lang]}</strong></span></div>
      {!!reading.reviewed?.length && <table className="me-record">
        <thead><tr><th>{t('Question', '題目')}</th><th>{t('Evidence I chose', '我選的證據')}</th><th>{t('Hints used', '提示次數')}</th></tr></thead>
        <tbody>{reading.reviewed.map(q => <tr key={q.number}><th scope="row">
          {t('Question ', '問題 ')}{q.number} · <span lang="en">{q.question}</span></th>
          <td lang="en">{q.sentence}</td><td><strong>{q.hints}</strong></td></tr>)}</tbody>
      </table>}
      {reading.checkAvailable && <p>{t('Independent check', '獨立練習')} · {reading.check.denominator ? reading.check.numerator + ' / ' + reading.check.denominator : t('No scored attempt', '尚無計分紀錄')}</p>}
    </> : <p>{error ? t(error, '未能載入閱讀紀錄。') : attempt ? t('Loading reading…', '正在載入閱讀…') : t('Start a reading to see your learning record.', '開始閱讀後便可查看學習紀錄。')}</p>}
    <PageLink href="#check">{t('Starting check', '起點評估')}</PageLink>
  </section>
}

function Effort({ student }: { student: Student | null }) {
  const { lang, t } = useLocale()
  const key = student && 'lexiguide.mood.' + student.studentId + '.' + dayAfter()
  const [mood, setMood] = useState(() => key ? localStorage.getItem(key) : null)
  const dates = [
    ...readingLessons.map(lastCompletion),
    ...(student ? loadSessions(student.studentId).filter(s => s.completed).map(s => s.date) : []),
  ].flatMap(stamp => stamp ? [dayAfter(0, new Date(stamp))] : [])
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = dayAfter(i - 6)
    return { date, count: dates.filter(day => day === date).length }
  })
  const highest = Math.max(1, ...days.map(d => d.count))
  const formatter = new Intl.DateTimeFormat(lang === 'zh' ? 'zh-HK' : 'en', { weekday: 'narrow' })
  return <div className="me-columns">
    <section className="me-details">
      <h2>{t('Completed in the last 7 days', '最近七天完成的練習')}</h2>
      <ol className="effort-week">{days.map(d => <li key={d.date}>
        <strong>{d.count}</strong>
        <div style={{ height: 95 * d.count / highest }} />
        <time dateTime={d.date} aria-label={d.date}>{formatter.format(new Date(d.date + 'T12:00'))}</time>
      </li>)}</ol>
      <p>{t('Includes completed guided sessions and the latest finish for each story on this device.',
        '包括這部裝置上已完成的引導練習，以及每篇故事最近一次完成的紀錄。')}</p>
    </section>
    <section className="me-details"><h2>{t('Effort and mood', '努力與心情')}</h2>
      {key ? <><p>{t('How did practice feel today? Your check-in stays in this browser.', '今天練習時感覺如何？紀錄只會儲存在這個瀏覽器。')}</p>
        <div className="me-options">{['Comfortable', 'Challenging', 'Mixed'].map((v, i) => <button key={v} aria-pressed={mood === v} onClick={() => {
          localStorage.setItem(key, v)
          setMood(v)
        }}><svg aria-hidden="true" viewBox="0 0 34 34" width="32" height="32">
          <circle cx="17" cy="17" r="16" fill={['#a5d1b8','#efaa91','#f6ce68'][i]} stroke="#20322f" />
          <path d={'M11 12v2m12-2v2M10 21' + ['q7 8 14 0','q7-6 14 0','h14'][i]} fill="none" stroke="#20322f" strokeWidth="2.4" strokeLinecap="round"/>
        </svg>{t(v, ['輕鬆', '有挑戰', '兩者都有'][i])}</button>)}</div>
        {mood && <button onClick={() => { localStorage.removeItem(key); setMood(null) }}>{t('Clear today’s check-in', '清除今天的紀錄')}</button>}</> :
        <PageLink href="#me/profile">{t('Create learner profile', '建立學生檔案')}</PageLink>}
    </section>
  </div>
}

export function LearningDetails({ page, student }: { page: Detail; student: Student | null }) {
  const { t } = useLocale()
  return <main className="student-home me-space"><MeTabs active={page} />
    {page === 'habits' ? <Habits /> : page === 'trophies' ?
      <section className="me-details"><h2>{t('Trophies', '獎章')}</h2><StoryAward /></section> :
      <Effort student={student} />}
  </main>
}
