import { useState, type ReactNode } from 'react'
import { TASKS, type TaskType } from '../../../shared/tasks'
import { loadSessions, type Student } from '../../lib/store'
import { BrandLogo } from '../Brand/BrandLogo'
import { lastCityCompletion } from '../EvidenceReading/reading-api'
import './student-home.css'

interface Props {
  student: Student | null
  busy: boolean
  onStart: (type?: TaskType) => void
  onMaterials?: () => void
  onProgress: () => void
  onSettings: () => void
  onEnsureStudent: (name: string, grade: string) => void
  status: ReactNode
}

const activities = [
  { type: 'reading', label: 'Read', detail: 'Find the main idea in a short story.' },
  { type: 'writing', label: 'Write', detail: 'Tell a story about a day you remember.' },
  { type: 'vocabulary', label: 'Words', detail: 'Practise using words for feelings.' },
] as const

const icons = {
  home: 'M3 10 12 3l9 7v10h-6v-6H9v6H3z',
  reading: 'M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1zm0 0v14',
  writing: 'm4 16-1 5 5-1L21 7l-4-4zm9-9 4 4',
  vocabulary: 'M5 3h14v18l-7-5-7 5z',
  progress: 'M3 3v18h18M7 16l4-5 4 2 6-8',
} as const

function Icon({ name }: { name: keyof typeof icons }) {
  return <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>
}

export function WelcomeScreen({ student, busy, onStart, onMaterials, onProgress, onSettings, onEnsureStudent, status }: Props) {
  const [pendingActivity, setPendingActivity] = useState<TaskType | 'all' | null>(null)
  const [name, setName] = useState('')
  const [grade, setGrade] = useState('Form 3')
  const reading = TASKS.reading[0]
  const today = new Date()
  const completedToday = new Set((student ? loadSessions(student.studentId) : [])
    .filter(session => session.completed && new Date(session.date).toDateString() === today.toDateString())
    .map(session => session.goalType))
  const lastReading = lastCityCompletion()
  if (lastReading && new Date(lastReading).toDateString() === today.toDateString()) completedToday.add('reading')
  const completedCount = activities.filter(({ type }) => completedToday.has(type)).length

  function start(activity: TaskType | 'all') {
    if (activity === 'reading') { window.location.hash = 'read-city'; return }
    if (student) onStart(activity === 'all' ? undefined : activity)
    else setPendingActivity(activity)
  }

  return (
    <div className="student-home" id="student-home">
      <header className="student-bar">
        <BrandLogo />
        <div className="home-tools"><a href="#city-report">Teacher report</a>
          <button type="button" onClick={onSettings} disabled={busy}>Settings</button></div>
      </header>
      <div className="student-layout">
        <nav className="student-nav" aria-label="Student navigation">
          <a href="#student-home" aria-current={pendingActivity ? undefined : 'page'} onClick={() => setPendingActivity(null)}>
            <Icon name="home" />Home
          </a>
          {activities.map(({ type, label }) => (
            <button key={type} type="button" disabled={busy} onClick={() => start(type)}>
              <Icon name={type} />{label}
            </button>
          ))}
          {student && <button type="button" disabled={busy} onClick={onProgress}><Icon name="progress" />My progress</button>}
        </nav>
        <main className="student-content">
          {status}
          {pendingActivity ? (
            <form className="student-profile" onSubmit={event => {
              event.preventDefault()
              if (!name.trim() || busy) return
              onEnsureStudent(name.trim(), grade)
              onStart(pendingActivity === 'all' ? undefined : pendingActivity)
            }}>
              <button type="button" className="student-back" onClick={() => setPendingActivity(null)}>← Home</button>
              <h1>Set up your learner profile</h1>
              <p>{pendingActivity === 'all' ? 'Choose your first activity next.' : 'Up next: ' + TASKS[pendingActivity][0].title}</p>
              <label htmlFor="name">Your first name or nickname</label>
              <input id="name" autoFocus value={name} maxLength={30} onChange={e => setName(e.target.value)} required />
              <label htmlFor="grade">Your form</label>
              <select id="grade" value={grade} onChange={e => setGrade(e.target.value)}>
                {['Form 1', 'Form 2', 'Form 3', 'Form 4', 'Form 5', 'Form 6'].map(form => <option key={form}>{form}</option>)}
              </select>
              <button className="student-primary" disabled={busy || !name.trim()}>Continue</button>
            </form>
          ) : (
            <>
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
                  <p>Read Leo’s story and look for the moment his new city starts to feel like home.</p>
                  <button className="student-primary" type="button" disabled={busy} onClick={() => start('reading')}>Start reading <span aria-hidden="true">→</span></button>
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
                      <div><strong>{TASKS[type][0].title}</strong><p>{completedToday.has(type) ? 'You practised ' + type + ' today.' : detail}</p></div>
                      <button type="button" disabled={busy} onClick={() => start(type)} aria-label={label + ': ' + TASKS[type][0].title}>
                        Start <span aria-hidden="true">↗</span>
                      </button>
                    </li>
                  ))}
                </ul>
                <button className="student-text-button" type="button" disabled={busy} onClick={() => start('all')}>See all activities →</button>
              </section>
              {onMaterials && <section className="student-schoolwork">
                <div><h2>Work from school</h2><p>Bring a worksheet or a page from class into the reader.</p></div>
                <button type="button" disabled={busy} onClick={onMaterials}>Use my schoolwork</button>
              </section>}
            </>
          )}
        </main>
      </div>
    </div>
  )
}
