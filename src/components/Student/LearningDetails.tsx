import { useEffect, useState } from 'react'
import { useLocale } from '../../lib/locale'
import { existingAttempt, lastCompletion, recentLesson, levelName, request, type Reading } from '../EvidenceReading/reading-api'
import { readingLessons } from '../../lib/reading-lessons'
import { dayAfter } from '../../lib/word-packs'
import type { Student } from '../../lib/store'
import { MeTabs } from './MePages'
import { PageLink } from './StudentNav'

export type Detail = 'habits' | 'trophies' | 'mood'
export function LearningDetails({ page, student }: { page: Detail; student: Student | null }) {
  const { lang, t } = useLocale()
  const lesson = recentLesson()
  const attempt = existingAttempt(lesson)
  const finished = readingLessons.filter(item => lastCompletion(item))
  const [reading, setReading] = useState<Reading | null>(null)
  const [error, setError] = useState('')
  const key = student && 'lexiguide.mood.' + student.studentId + '.' + dayAfter()
  const [mood, setMood] = useState(() => key ? localStorage.getItem(key) : null)
  useEffect(() => {
    if (!attempt || page !== 'habits') return
    const controller = new AbortController()
    request<Reading>('open', { attempt, pack: lesson.pack }, controller.signal).then(data => {
      if (!controller.signal.aborted) setReading(data)
    }).catch(e => { if (!controller.signal.aborted) setError(e.message) })
    return () => controller.abort()
  }, [page, attempt, lesson])
  return <main className="student-home"><div className="portal-content"><h1>{t('Me', '我的')}</h1><MeTabs active={page} />
    <section className="portal-card">
      {page === 'habits' ? <><h2>{t('How I learn', '我的學習方式')}</h2><PageLink href="#check">{t('Starting check', '起點評估')}</PageLink>{reading ? <>
        <h3 lang="en">{lesson.title}</h3><p>{t('Current reading support', '目前的閱讀支援')} · {levelName[reading.help.level][lang]}</p>
        {reading.checkAvailable && <p>{t('Independent check', '獨立練習')} · {reading.check.denominator ? reading.check.numerator + ' / ' + reading.check.denominator : t('No scored attempt', '尚無計分紀錄')}</p>}
        {reading.reviewed?.map(q => <p key={q.number}>{t('Question ' + q.number + ' · ' + q.hints + (q.hints === 1 ? ' hint' : ' hints') + ' used',
          '問題 ' + q.number + ' · 使用了 ' + q.hints + ' 次提示')}</p>)}
      </> : <p>{error ? t(error, '未能載入閱讀紀錄。') : attempt ? t('Loading reading…', '正在載入閱讀…') : t('Start a reading to see your learning record.', '開始閱讀後便可查看學習紀錄。')}</p>}</> :
      page === 'trophies' ? <><h2>{t('Trophies', '獎章')}</h2><h3>{t('Story finisher', '完成故事')}</h3>
        <p>{finished.length ? t('Earned for completing ' + finished.map(item => item.title).join(' and ') + '.',
          '已完成 ' + finished.map(item => item.title).join(' 和 ') + '，獲得此獎章。') : t('Complete a story to earn this badge.', '讀完一篇故事便可獲得此獎章。')}</p></> :
      <><h2>{t('Effort and mood', '努力與心情')}</h2>{key ? <><p>{t('How did practice feel today? Your check-in stays in this browser.', '今天練習時感覺如何？紀錄只會儲存在這個瀏覽器。')}</p>
        {['Comfortable', 'Challenging', 'Mixed'].map((v, i) => <button key={v} aria-pressed={mood === v} onClick={() => {
          localStorage.setItem(key, v); setMood(v)
        }}>{t(v, ['輕鬆', '有挑戰', '兩者都有'][i])}</button>)}
        {mood && <button onClick={() => { localStorage.removeItem(key); setMood(null) }}>{t('Clear today’s check-in', '清除今天的紀錄')}</button>}</> :
        <PageLink href="#me/profile">{t('Create learner profile', '建立學生檔案')}</PageLink>}</>}
    </section></div></main>
}
