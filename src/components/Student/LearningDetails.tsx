import { useEffect, useState } from 'react'
import { existingAttempt, lastCompletion, recentLesson, levelName, request, type Reading } from '../EvidenceReading/reading-api'
import { readingLessons } from '../../lib/reading-lessons'
import { dayAfter } from '../../lib/word-packs'
import type { Student } from '../../lib/store'
import { MeTabs } from './MePages'
import { PageLink } from './StudentNav'

export type Detail = 'habits' | 'trophies' | 'mood'
export function LearningDetails({ page, student }: { page: Detail; student: Student | null }) {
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
  return <main className="student-home"><div className="portal-content"><h1>Me</h1><MeTabs active={page} />
    <section className="portal-card">
      {page === 'habits' ? <><h2>How I learn</h2><PageLink href="#check">Starting check</PageLink>{reading ? <>
        <h3>{lesson.title}</h3><p>Current reading support · {levelName[reading.help.level].en}</p>
        {reading.checkAvailable && <p>Independent check · {reading.check.denominator ? reading.check.numerator + ' / ' + reading.check.denominator : 'No scored attempt'}</p>}
        {reading.reviewed?.map(q => <p key={q.number}>Question {q.number} · {q.hints} {q.hints === 1 ? 'hint' : 'hints'} used</p>)}
      </> : <p>{error || (attempt ? 'Loading reading…' : 'Start a reading to see your learning record.')}</p>}</> :
      page === 'trophies' ? <><h2>Trophies</h2><h3>Story finisher</h3>
        <p>{finished.length ? 'Earned for completing ' + finished.map(item => item.title).join(' and ') + '.' : 'Complete a story to earn this badge.'}</p></> :
      <><h2>Effort and mood</h2>{key ? <><p>How did practice feel today? Your check-in stays in this browser.</p>
        {['Comfortable', 'Challenging', 'Mixed'].map(v => <button key={v} aria-pressed={mood === v} onClick={() => {
          localStorage.setItem(key, v); setMood(v)
        }}>{v}</button>)}
        {mood && <button onClick={() => { localStorage.removeItem(key); setMood(null) }}>Clear today’s check-in</button>}</> :
        <PageLink href="#me/profile">Create learner profile</PageLink>}</>}
    </section></div></main>
}
