import { useEffect, useState } from 'react'
import { TASKS, type TaskType } from '../../../shared/tasks'
import { guestReadingInTab, keepGuestReading } from '../EvidenceReading/reading-api'
import { GoalDetailScreen } from '../GoalSetter/GoalScreens'
import { ConfidenceScreen } from '../Reflection/ConfidenceScreen'
import { backTo, navigate } from '../../lib/student-navigation'
import type { Student } from '../../lib/store'

const activitiesByTab = { write: 'writing', words: 'vocabulary', speak: 'speaking' } as const
export type ActivityTab = keyof typeof activitiesByTab
export function goalDraftKey(id: string, type: TaskType) {
  return 'lexiguide.goal.' + id + '.' + TASKS[type][0].id
}

interface Props {
  tab: ActivityTab
  confidence: boolean
  student: Student | null
  busy: boolean
  ensureStudent: (name: string, grade: string) => Student
  onBegin: (type: TaskType, goal: string, rating: number) => void
}

export function ActivitySetup({ tab, confidence, student, busy, ensureStudent, onBegin }: Props) {
  const [name, setName] = useState('')
  const [grade, setGrade] = useState('Form 3')
  const [keepReading, setKeepReading] = useState(true)
  const guestAttempt = student ? null : guestReadingInTab()
  const type = activitiesByTab[tab]
  const goalPath = '#' + tab + '/goal'
  const parent = tab === 'speak' ? '#activities' : '#' + tab
  const key = student ? goalDraftKey(student.studentId, type) : ''
  const draft = key ? sessionStorage.getItem(key) ?? '' : ''
  useEffect(() => {
    if (confidence && !draft.trim()) navigate(goalPath, true)
  }, [confidence, draft, goalPath])
  if (!student) return <main className="student-home"><div className="portal-content">
    <form className="student-profile" onSubmit={e => {
      e.preventDefault()
      if (!name.trim() || busy) return
      const profile = ensureStudent(name.trim(), grade)
      if (guestAttempt && keepReading) keepGuestReading(profile.studentId, guestAttempt)
    }}>
      <button type="button" className="student-back" onClick={() => backTo(parent)}>← Back</button>
      <h1>Set up your learner profile</h1>
      <p>Up next: {TASKS[type][0].title}</p>
      <label htmlFor="profile-name">Your first name or nickname</label>
      <input id="profile-name" value={name} onChange={e => setName(e.target.value)} maxLength={30} required />
      <label htmlFor="profile-grade">Your form</label>
      <select id="profile-grade" value={grade} onChange={e => setGrade(e.target.value)}>
        {[1, 2, 3, 4, 5, 6].map(n => <option key={n}>Form {n}</option>)}
      </select>
      {guestAttempt && <label><input type="checkbox" checked={keepReading} onChange={e => setKeepReading(e.target.checked)} /> Keep this tab’s A New City reading with my profile</label>}
      <button className="student-primary" disabled={busy || !name.trim()}>Continue</button>
    </form></div></main>
  if (confidence && draft.trim()) return <ConfidenceScreen busy={busy} title="How do you feel about this goal?"
    subtitle="Pick the face that shows how sure you feel right now."
    onBack={() => history.state?.studentFrom === goalPath ? history.back() : navigate(goalPath, true)}
    onSubmit={n => onBegin(type, draft.trim(), n)} />
  return <GoalDetailScreen key={key} taskType={type} taskTitle={TASKS[type][0].title} initialText={draft}
    onDraftChange={value => sessionStorage.setItem(key, value)}
    onBack={() => backTo(parent)} onConfirm={goal => {
      sessionStorage.setItem(key, goal)
      navigate('#' + tab + '/confidence')
    }} />
}
