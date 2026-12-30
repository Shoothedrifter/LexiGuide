import type { Student } from '../../lib/store'
import { useEffect, useRef, useState } from 'react'
import { TASKS, type TaskType } from '../../../shared/tasks'
import { existingAttempt, lastReadingPosition, rememberReadingPosition, request, type Reading } from '../EvidenceReading/reading-api'
import { personalTasks } from '../../lib/writing-tasks'
import { personalWritingKey, resumeWriting } from '../Writing/WritingStudio'
import { WordPacks } from '../Words/WordPacks'
import { cityLesson, readingLessons, type ReadingLesson } from '../../lib/reading-lessons'
import { PageLink } from './StudentNav'

export function ReadingShelf({ progress = false }: { progress?: boolean }) {
  return <>{readingLessons.map(lesson => <ReadingCard key={lesson.pack} lesson={lesson} progress={progress} />)}</>
}

function ReadingCard({ lesson, progress }: { lesson: ReadingLesson; progress: boolean }) {
  const attempt = existingAttempt(lesson)
  const [reading, setReading] = useState(() => lastReadingPosition(attempt))
  useEffect(() => {
    setReading(lastReadingPosition(attempt))
    if (!attempt) return
    const controller = new AbortController()
    const refresh = () => setReading(lastReadingPosition(attempt))
    window.addEventListener('storage', refresh)
    const saved = lastReadingPosition(attempt)
    if (!saved || (progress && !saved.check)) {
      // Older local attempts predate the progress card. Recover once from the server.
      request<Reading>('open', { attempt, pack: lesson.pack }, controller.signal).then(view => {
        if (!controller.signal.aborted) { rememberReadingPosition(attempt, view); refresh() }
      }).catch(() => {})
    }
    return () => { controller.abort(); window.removeEventListener('storage', refresh) }
  }, [attempt, progress, lesson])
  const previewLink = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!progress && history.state?.shelfOrigin === lesson.preview) {
      previewLink.current?.querySelector('a')?.focus({ preventScroll: true })
      window.scrollTo(0, history.state.shelfScroll ?? 0)
    }
  }, [progress, lesson])
  const completed = reading?.stage === 'done'
  const state = reading?.checking ? 'Independent question · On the Ferry'
    : completed ? 'Reading complete' : reading ? 'Question ' + (reading.index + 1) + ' of ' + reading.total : ''
  return <section aria-label={lesson.title} className={progress ? 'card' : 'portal-card'}>
    <h2>{lesson.title}</h2>
    <p>{state || (progress ? (attempt ? 'Open this reading to see your progress.' : 'Your reading progress will appear here.') : lesson.description)}</p>
    {progress && reading?.check && lesson.pack === cityLesson.pack && <p>Independent check · {reading.check.denominator
      ? reading.check.numerator + ' / ' + reading.check.denominator : 'No scored attempt'}</p>}
    {!progress && <div ref={previewLink}><PageLink href={lesson.preview} className="student-primary" onClick={() => {
      history.replaceState({ ...history.state, shelfOrigin: lesson.preview, shelfScroll: window.scrollY }, '')
    }}>Read first</PageLink></div>}
    <PageLink className={progress ? 'btn-secondary' : 'student-primary'} href={lesson.reader}>{completed ? 'View completed reading' : attempt ? 'Continue reading' : 'Start reading'}</PageLink>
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
    {page === 'Write' && <section className="portal-card"><h2>Writing tasks</h2>
      {Object.entries(personalTasks).map(([id, task]) => <p key={id}><PageLink href={'#write/task/' + id + '/' + resumeWriting(personalWritingKey(id))}>
        {localStorage.getItem(personalWritingKey(id)) ? 'Continue composing' : 'Compose'} · {task.title}{id === 'email' && ' (short email)'}
      </PageLink></p>)}
    </section>}
    {page === 'Words' && <WordPacks route="#words" />}
    {page === 'Read' ? <ReadingShelf /> : page === 'Me' ? <section className="portal-card">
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
