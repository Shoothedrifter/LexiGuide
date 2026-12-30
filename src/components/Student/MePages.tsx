import { useState } from 'react'
import type { Student } from '../../lib/store'
import { PageLink } from './StudentNav'

const backgrounds = ['Paper', 'Mint', 'Sky', 'Apricot', 'Lavender'] as const

export function MeTabs({ active }: { active: 'page' | 'setup' | 'learning' | 'habits' | 'trophies' | 'mood' }) {
  return <nav className="portal-actions me-tabs" aria-label="Me sections">
    <PageLink href="#me" aria-current={active === 'page' ? 'page' : undefined}>My page</PageLink>
    <PageLink href="#me/setup" aria-current={active === 'setup' ? 'page' : undefined}>Set up</PageLink>
    <PageLink href="#me/progress" aria-current={active === 'learning' ? 'page' : undefined}>My learning</PageLink>
    <PageLink href="#me/habits" aria-current={active === 'habits' ? 'page' : undefined}>How I learn</PageLink>
    <PageLink href="#me/trophies" aria-current={active === 'trophies' ? 'page' : undefined}>Trophies</PageLink>
    <PageLink href="#me/mood" aria-current={active === 'mood' ? 'page' : undefined}>Effort and mood</PageLink>
  </nav>
}

export function MePage({ student, setup }: { student: Student | null; setup: boolean }) {
  const key = student && 'lexiguide.profile.background.' + student.studentId
  const [colour, setColour] = useState(() => key ? localStorage.getItem(key) : null)
  return <main className="student-home"><div className="portal-content">
    <h1>Me</h1>
    <MeTabs active={setup ? 'setup' : 'page'} />
    {setup ? <section className="portal-card">
      <h2>Set up</h2>
      {student && <p>{student.name} · {student.grade}</p>}
      <PageLink href="#me/profile">{student ? 'Edit learner profile' : 'Create learner profile'}</PageLink>
      <p><PageLink href="#check">Starting check</PageLink></p>
      <h3>Reading and voice</h3>
      <p>Change your reading colour, text size, voice or input preferences.</p>
      <PageLink href="#me/settings">Settings</PageLink>
    </section> : <section className="portal-card me-profile-card" data-colour={colour}>
      <h2>{student?.name ?? 'My page'}</h2>
      {student && <p>{student.grade}</p>}
      <div className="portal-actions">
        <PageLink href="#me/profile">{student ? 'Edit learner profile' : 'Create learner profile'}</PageLink>
        <PageLink href="#practice/school">School practice</PageLink>
        <PageLink href="#practice/game">Games</PageLink>
        <PageLink href="#me/progress">My Progress</PageLink><PageLink href="#me/settings">Settings</PageLink>
      </div>
      {key && <label>My page background <select value={colour ?? backgrounds[0]} onChange={event => {
        localStorage.setItem(key, event.target.value)
        setColour(event.target.value)
      }}>{backgrounds.map(value => <option key={value}>{value}</option>)}</select></label>}
    </section>}
  </div></main>
}
