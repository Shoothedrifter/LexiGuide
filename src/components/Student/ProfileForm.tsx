import { useState } from 'react'
import { attachGuestWork, hasGuestWork } from '../../lib/learner-work'
import type { Student } from '../../lib/store'
import { readingLessons } from '../../lib/reading-lessons'
import { guestReadingInTab, keepGuestReading } from '../EvidenceReading/reading-api'

interface Props {
  student: Student | null
  busy: boolean
  nextTask?: string
  onBack: () => void
  onSave: (name: string, grade: string) => Student
  onSaved?: () => void
}

export function ProfileForm({ student, busy, nextTask, onBack, onSave, onSaved }: Props) {
  const [name, setName] = useState(student?.name ?? '')
  const [grade, setGrade] = useState(student?.grade ?? 'Form 3')
  const [keepReading, setKeepReading] = useState(true)
  const [keepWork, setKeepWork] = useState(true)
  const guestWork = !student && hasGuestWork()
  const [error, setError] = useState('')
  const guestReadings = student ? [] : readingLessons.filter(lesson => guestReadingInTab(lesson))
  return <main className="student-home"><div className="portal-content">
    <form className="student-profile" onSubmit={e => {
      e.preventDefault()
      if (!name.trim() || busy) return
      try {
        const profile = onSave(name.trim(), grade)
        if (keepReading) for (const lesson of guestReadings) {
          const attempt = guestReadingInTab(lesson)
          if (attempt) keepGuestReading(profile.studentId, lesson, attempt)
        }
        if (guestWork && keepWork) attachGuestWork(profile.studentId)
        onSaved?.()
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Could not save your profile.')
      }
    }}>
      <button type="button" className="student-back" onClick={onBack}>{nextTask ? '← Back' : 'Cancel'}</button>
      <h1>{student ? 'Edit learner profile' : 'Set up your learner profile'}</h1>
      {nextTask && <p>Up next: {nextTask}</p>}
      <label htmlFor="profile-name">Your first name or nickname</label>
      <input id="profile-name" value={name} onChange={e => setName(e.target.value)} maxLength={30} required />
      <label htmlFor="profile-grade">Your form</label>
      <select id="profile-grade" value={grade} onChange={e => setGrade(e.target.value)}>
        {[1, 2, 3, 4, 5, 6].map(n => <option key={n}>Form {n}</option>)}
      </select>
      {guestReadings.length > 0 && <label><input type="checkbox" checked={keepReading} onChange={e => setKeepReading(e.target.checked)} /> Keep this tab’s reading with my profile ({guestReadings.map(lesson => lesson.title).join(', ')})</label>}
      {guestWork && <label><input type="checkbox" checked={keepWork} onChange={e => setKeepWork(e.target.checked)} /> Keep drafts, word packs and practice progress from this tab</label>}
      {error && <p role="alert">{error}</p>}
      <button className="student-primary" disabled={busy || !name.trim()}>{nextTask ? 'Continue' : 'Save profile'}</button>
    </form></div></main>
}
