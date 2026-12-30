import { useEffect, useState } from 'react'
import { TASKS, type TaskType } from '../../../shared/tasks'
import { existingAttempt, lastReadingPosition, rememberReadingPosition, request, type Reading } from '../EvidenceReading/reading-api'
import type { Student } from '../../lib/store'
import { PageLink } from './StudentNav'

export function CityCard({ progress = false }: { progress?: boolean }) {
  const attempt = existingAttempt()
  const [reading, setReading] = useState(() => lastReadingPosition(attempt))
  useEffect(() => {
    setReading(lastReadingPosition(attempt))
    if (!attempt) return
    const controller = new AbortController()
    const refresh = () => setReading(lastReadingPosition(attempt))
    window.addEventListener('storage', refresh)
    if (!lastReadingPosition(attempt)) {
      // Older local attempts predate the progress card. Recover once from the server.
      request<Reading>('open', { attempt }, controller.signal).then(view => {
        if (!controller.signal.aborted) { rememberReadingPosition(attempt, view); refresh() }
      }).catch(() => {})
    }
    return () => { controller.abort(); window.removeEventListener('storage', refresh) }
  }, [attempt])
  const completed = reading?.stage === 'done'
  const state = reading?.checking ? 'Independent question · On the Ferry'
    : completed ? 'Reading complete' : reading ? 'Question ' + (reading.index + 1) + ' of ' + reading.total : ''
  return <section className={progress ? 'card' : 'portal-card'}>
    <h2>A New City</h2>
    <p>{state || (progress ? (attempt ? 'Open this reading to see your progress.' : 'Your reading progress will appear here.') : 'Read Leo’s story, choose evidence and explain your answer.')}</p>
    <PageLink className={progress ? 'btn-secondary' : 'student-primary'} href="#read-city">{completed ? 'View completed reading' : attempt ? 'Continue reading' : 'Start reading'}</PageLink>
  </section>
}

interface PageProps {
  page: 'Read' | 'Write' | 'Words' | 'Me'
  student: Student | null
  activeType: TaskType | null
}

export function StudentPages({ page, student, activeType }: PageProps) {
  const task = page === 'Write' ? TASKS.writing[0] : TASKS.vocabulary[0]
  const resume = activeType === task.type
  return <main className="student-home"><div className="portal-content">
    <h1>{page}</h1>
    {page === 'Read' ? <CityCard /> : page === 'Me' ? <section className="portal-card">
      <h2>{student?.name ?? 'My learning'}</h2>
      {student && <p>{student.grade}</p>}
      <div className="portal-actions"><PageLink href="#me/progress">My Progress</PageLink><PageLink href="#me/settings">Settings</PageLink></div>
    </section> : <section className="portal-card">
      <h2>{task.title}</h2><p>{task.content}</p>
      <PageLink className="student-primary" href={resume ? '#session' : page === 'Write' ? '#write/goal' : '#words/goal'}>
        {resume ? 'Continue ' + task.title : page === 'Write' ? 'Open writing task' : 'Open word practice'}
      </PageLink>
    </section>}
  </div></main>
}
