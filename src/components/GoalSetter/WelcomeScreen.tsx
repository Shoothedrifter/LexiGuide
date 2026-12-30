import type { ReactNode } from 'react'
import { TASKS, type TaskType } from '../../../shared/tasks'
import { loadSessions, type Student } from '../../lib/store'
import { activityRoute, navigate } from '../../lib/student-navigation'
import { PageLink } from '../Student/StudentNav'
import { loadPacks, dayAfter } from '../../lib/word-packs'
import { personalWritingKey, resumeWriting } from '../Writing/WritingStudio'
import { readingLessons } from '../../lib/reading-lessons'
import { lastCompletion, recentLesson, readingShortcutLabel } from '../EvidenceReading/reading-api'
import './student-home.css'

interface Props {
  student: Student | null
  busy: boolean
  onMaterials?: () => void
  status: ReactNode
}

const activities = [
  { type: 'reading', label: 'Read', detail: 'Find the main idea in a short story.' },
  { type: 'writing', label: 'Write', detail: 'Tell a story about a day you remember.' },
  { type: 'vocabulary', label: 'Words', detail: 'Practise using words for feelings.' },
] as const

const icons = {
  reading: 'M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1zm0 0v14',
  writing: 'm4 16-1 5 5-1L21 7l-4-4zm9-9 4 4',
  vocabulary: 'M5 3h14v18l-7-5-7 5z',
} as const

function Icon({ name }: { name: keyof typeof icons }) {
  return <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>
}

export function WelcomeScreen({ student, busy, onMaterials, status }: Props) {
  const reading = recentLesson()
  const today = new Date()
  const completedToday = new Set((student ? loadSessions(student.studentId) : [])
    .filter(session => session.completed && new Date(session.date).toDateString() === today.toDateString())
    .map(session => session.goalType))
  if (readingLessons.some(lesson => {
    const completed = lastCompletion(lesson)
    return completed && new Date(completed).toDateString() === today.toDateString()
  })) completedToday.add('reading')
  const completedCount = activities.filter(({ type }) => completedToday.has(type)).length

  const duePack = loadPacks().find(p => p.cards.some(c => c.due <= dayAfter()))
  function start(activity: TaskType | 'all') {
    if (activity === 'reading') navigate(reading.reader)
    else if (activity === 'writing') navigate('#write/task/story/' + resumeWriting(personalWritingKey('story')))
    else navigate(activityRoute[activity])
  }

  return (
    <div className="student-home" id="student-home">
      <main className="portal-content student-content">
        {status}
        <div className="student-dateline">
          <span>English practice</span>
          <span>
            {today.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
          </span>
        </div>
        <section className="student-feature" aria-labelledby="reading-title">
          <div>
            <p className="student-eyebrow">{student ? 'Hello, ' + student.name + '.' : 'Today’s reading'}</p>
            <h1 id="reading-title">{reading.title}</h1>
            <p>{reading.description}</p>
            <button className="student-primary" type="button" disabled={busy} onClick={() => start('reading')}>{readingShortcutLabel(reading)} <span aria-hidden="true">→</span></button>
          </div>
          <blockquote><span aria-hidden="true">“</span>{reading.content.split('\n')[0]}</blockquote>
        </section>
        <section className="student-plan" aria-labelledby="plan-title">
          <div className="student-section-head">
            <h2 id="plan-title">Your plan for today</h2>
            <span>{completedCount} of {activities.length} skills practised</span>
          </div>
          <ul>
            {activities.map(({ type, label, detail }) => (
              <li key={type}>
                <span className={'student-tile tile-' + type}><Icon name={type} /></span>
                <div><strong>{(type === 'reading' ? reading.title : TASKS[type][0].title)}</strong><p>{completedToday.has(type) ? 'You practised ' + type + ' today.' : detail}</p></div>
                <button type="button" disabled={busy} onClick={() => start(type)} aria-label={label + ': ' + (type === 'reading' ? reading.title : TASKS[type][0].title)}>
                  Start <span aria-hidden="true">↗</span>
                </button>
              </li>
            ))}
          </ul>
          <button className="student-text-button" type="button" disabled={busy} onClick={() => start('all')}>See all activities →</button>
        </section>
        <section className="student-schoolwork"><div><h2>More practice</h2>
          <p>Choose a short exercise or write about something you noticed today.</p></div>
          <div className="portal-actions"><PageLink href="#practice">School practice, languages and games</PageLink>
            <PageLink href={'#write/task/journal/' + resumeWriting(personalWritingKey('journal'))}>Daily writing topic</PageLink><PageLink href="#check">Starting check</PageLink></div>
        </section>
        {duePack && <p><PageLink href={'#words/' + duePack.id}>Review words due today · {duePack.title}</PageLink></p>}
        {onMaterials && <section className="student-schoolwork">
          <div><h2>Work from school</h2><p>Bring a worksheet or a page from class into the reader.</p></div>
          <button type="button" disabled={busy} onClick={onMaterials}>Use my schoolwork</button>
        </section>}
      </main>
    </div>
  )
}
