import { useEffect, useRef, useState } from 'react'
import { backTo, navigate } from '../../lib/student-navigation'
import { PageLink } from '../Student/StudentNav'
import { TeacherReport } from '../EvidenceReading/TeacherReport'
import { shortEmail, type WritingSubmission } from '../../lib/writing-tasks'
import { cityLesson, readingLessons } from '../../lib/reading-lessons'
import { StudentReading } from '../EvidenceReading/StudentReading'
import { WritingStudio, resumeWriting } from '../Writing/WritingStudio'
import { FamilySchool } from './FamilySchool'
import { ClassLibrary } from './ClassLibrary'
import { PublishWork } from './PublishWork'
import { demoRequest, type Seat, type View, type Work, type TurnIn } from './demo-api'
import '../EvidenceReading/evidence.css'

function DemoLobby() {
  const key = 'lexiguide.demo.roles'
  const [seats, setSeats] = useState<Seat[]>(() => JSON.parse(sessionStorage.getItem(key) ?? '[]'))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function create() {
    setBusy(true)
    try {
      const data = await demoRequest<{ links: Seat[] }>(null, {})
      sessionStorage.setItem(key, JSON.stringify(data.links))
      setSeats(data.links)
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not create a classroom.') }
    finally { setBusy(false) }
  }
  return <main className="student-home"><div className="portal-content">
    <PageLink href="#student-home">Back to Home</PageLink><h1>Demo classroom</h1>
    <p>Practise with fictional learners Robin and Kit. Each role link opens only that role’s view. Use fictional work in this classroom.</p>
    {error && <p role="alert">{error}</p>}
    {seats.map(s => <p key={s.token}><PageLink href={'#demo/' + s.token}>{s.role} · {s.name}</PageLink></p>)}
    <button disabled={busy} className="student-primary" onClick={() => void create()}>{seats.length ? 'Create another demo classroom' : 'Create demo classroom'}</button>
  </div></main>
}

interface WorkProps { work: Work; row: TurnIn; base: string; recordKey: string; step?: string; act: (data: object) => Promise<void> }
function StudentWork({ work, row, base, recordKey, step, act }: WorkProps) {
  const back = base + '/work/' + work.id
  const [text, setText] = useState(() => sessionStorage.getItem(recordKey + '.answer') ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = (message: WritingSubmission) => act({ action: 'submit', work: work.id, ...message, expectedVersion: row.version })
  const email = work.writingTask === shortEmail.writingTask
  if (step && work.kind === 'writing') return <WritingStudio title={work.title} prompt={work.prompt} rubric={work.rubric}
    writingTask={work.writingTask} audience={email ? shortEmail.audience : 'My demo class'} latest={row.latest}
    recordKey={recordKey} step={step} back={back} base={back} submit={submit} />
  if (step === 'read' && row.attempt) return <StudentReading key={row.attempt} lesson={readingLessons.find(lesson => lesson.pack === work.pack) ?? cityLesson} lang="en" assignment={{ attempt: row.attempt, back }} />
  return <section className="portal-card classroom-form">
    <PageLink href={base}>My classwork</PageLink>
    <h2>{work.title}</h2><p>{work.prompt}</p><p>Due · {work.due}</p><p>{work.rubric}</p>
    {work.material && <details open><summary>{work.material.title}</summary><p className="draft-text">{work.material.text}</p></details>}
    {row.latest && <p>Submitted version {row.version}</p>}
    {row.feedback && <p>Teacher feedback · {row.feedback}</p>}
    {work.kind === 'writing' ? <PageLink href={back + '/' + resumeWriting(recordKey)}>Open assignment draft</PageLink> :
      <>{row.attempt ? <PageLink href={back + '/read'}>Open assigned reading</PageLink> :
        <label>My sentences<textarea value={text} maxLength={1000} onChange={e => {
          setText(e.target.value); sessionStorage.setItem(recordKey + '.answer', e.target.value)
        }} /></label>}
        <button disabled={busy || (!row.attempt && !text.trim())} onClick={async () => {
          setBusy(true)
          try { await submit({ text }); setError('') }
          catch (e) { setError(e instanceof Error ? e.message : 'Could not submit.') }
          finally { setBusy(false) }
        }}>Submit assignment</button></>}
    {error && <p role="alert">{error}</p>}
  </section>
}

function SubmittedText({ version }: { version: WritingSubmission }) {
  return <>{version.subject !== undefined && <p>Subject · {version.subject}</p>}<p className="draft-text">{version.text}</p></>
}

function TeacherWork({ work, row, pupil, base, act }: { work: Work; row: TurnIn; pupil: string; base: string; act: WorkProps['act'] }) {
  const key = base + '.' + work.id + '.' + pupil + '.' + row.version
  const [feedback, setFeedback] = useState(() => sessionStorage.getItem(key) ?? row.feedback)
  const [share, setShare] = useState(!!row.shared)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <article className="portal-card classroom-form"><h3>{work.title}</h3><p>{row.version ? 'Version ' + row.version : 'Assigned'}</p>
    {row.report && <PageLink href={base + '/evidence/' + work.id + '/' + pupil}>Open reading evidence</PageLink>}
    {!!row.history?.length && <details><summary>Previous submissions</summary>
      {row.history.map((v, i) => <div key={i}><h4>Version {i + 1}</h4><SubmittedText version={v} /></div>)}</details>}
    {row.latest && <><SubmittedText version={row.latest} /><p>Criteria · {work.rubric}</p>
      <label>Teacher feedback<textarea maxLength={1000} value={feedback} onChange={e => {
        sessionStorage.setItem(key, e.target.value); setFeedback(e.target.value)
      }} /></label>
      <label><input type="checkbox" checked={share} onChange={e => setShare(e.target.checked)} /> Share this version and feedback with the demo family</label>
      {error && <p role="alert">{error}</p>}
      <button disabled={busy || !feedback.trim()} onClick={async () => {
        setBusy(true)
        try { await act({ action: 'return', work: work.id, pupil, version: row.version, feedback, share }); sessionStorage.removeItem(key); setError('') }
        catch (e) { setError(e instanceof Error ? e.message : 'Could not return work.') }
        finally { setBusy(false) }
      }}>Return feedback</button>
      {row.feedback && <p>Returned · {row.feedback}</p>}</>}
  </article>
}
function SupportNote({ pupil, initial, act }: { pupil: string; initial: string; act: WorkProps['act'] }) {
  const [note, setNote] = useState(initial)
  const [status, setStatus] = useState('')
  return <details><summary>Teacher support note</summary>
    <label>Private classroom note <textarea value={note} maxLength={1000} onChange={e => setNote(e.target.value)} /></label>
    <button disabled={!note.trim()} onClick={async () => {
      try { await act({ action: 'note', pupil, note }); setStatus('Note saved.') }
      catch (e) { setStatus(e instanceof Error ? e.message : 'Could not save the note.') }
    }}>Save note</button><p role="status">{status}</p>
  </details>
}
function FamilyView({ view, section, base }: { view: View; section?: string; base: string }) {
  const [filter, setFilter] = useState('all')
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7).getTime()
  const visible = view.work.filter(w => {
    const entry = Object.values(w.pupils)[0]?.latest
    return entry && (section === 'past' ? filter === 'all' || w.kind === filter : entry.at >= start)
  })
  return <><nav className="portal-actions"><PageLink href={base}>This week</PageLink><PageLink href={base + '/past'}>Past work</PageLink>
    <PageLink href={base + '/help'}>How to help</PageLink><PageLink href={base + '/school'}>School</PageLink></nav>
    {section === 'school' ? <FamilySchool recordKey={base + '.meeting'} /> : section === 'help' ? <section className="portal-card"><h2>Reading together</h2>
      <details><summary>When a passage feels difficult</summary><p>Read one sentence together. Ask which word helped your child understand it.</p></details>
      <details><summary>After writing</summary><p>Ask which detail your child added and why.</p></details></section> :
      <section className="portal-card"><h2>{section === 'past' ? 'Past work' : 'This week'}</h2>
        {section === 'past' && <label>Filter by activity <select value={filter} onChange={e => setFilter(e.target.value)}>
          {['all', 'writing', 'reading', 'words', 'check'].map(k => <option key={k}>{k}</option>)}</select></label>}
        <p>{visible.length} shared {visible.length === 1 ? 'assignment' : 'assignments'}</p>
        {visible.map(w => { const row = Object.values(w.pupils)[0]; return <details key={w.id}>
          <summary>{w.title}</summary>{row.latest && <SubmittedText version={row.latest} />}<p>{row.feedback}</p></details> })}
      </section>}</>
}

function ClassroomView({ token, route }: { token: string; route: string }) {
  const [view, setView] = useState<View | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const stamp = useRef(0)
  const pending = useRef<{ payload: string; requestId: string } | null>(null)
  const [, , section, target, step] = route.split('/')
  const base = '#demo/' + token
  // Composing steps share the same assignment snapshot.
  const resource = section === 'work' || section === 'student' ? target : section
  useEffect(() => {
    let mounted = true
    async function refresh() {
      const order = ++stamp.current
      try {
        const data = await demoRequest<View>(token)
        if (mounted && order === stamp.current) { setView(data); setError('') }
      } catch (e) { if (mounted && order === stamp.current) setError(e instanceof Error ? e.message : 'Could not load classroom.') }
    }
    void refresh()
    window.addEventListener('focus', refresh)
    return () => { mounted = false; window.removeEventListener('focus', refresh) }
  }, [token, resource, reload])
  async function act(data: object) {
    const payload = JSON.stringify(data)
    const requestId = pending.current?.payload === payload ? pending.current.requestId : crypto.randomUUID()
    pending.current = { payload, requestId }
    const next = await demoRequest<View>(token, { ...data, requestId })
    stamp.current++
    pending.current = null
    setView(next)
  }
  const work = view?.work.find(w => w.id === target)
  let content
  if (!view) content = <p role="status">{error || 'Opening classroom…'}</p>
  else if (view.role === 'parent') content = <FamilyView view={view} section={section} base={base} />
  else if (view.role === 'student') content = work && section === 'work' ? <StudentWork work={work} row={Object.values(work.pupils)[0]} step={step}
    recordKey={'lexiguide.demo.draft.' + token + '.' + work.id} base={base} act={act} key={work.id} /> :
    <section className="portal-card"><h2>My classwork</h2>{view.work.length === 0 && <p>No assignments yet.</p>}
      {view.work.map(w => <p key={w.id}><PageLink href={base + '/work/' + w.id}>{w.title}</PageLink> · {w.due}</p>)}</section>
  else if (section === 'support') content = <><PageLink href={base}>Teacher Today</PageLink><h2>Support cards</h2>
    {Object.entries(view.roster!).map(([id, name]) => <article className="portal-card" key={id}><h3>{name}</h3>
      <SupportNote pupil={id} initial={view.notes?.[id] ?? ''} act={act} /><PageLink href={base + '/student/' + id}>Open learner report</PageLink></article>)}</>
  else if (section === 'helper') content = <><PageLink href={base}>Teacher Today</PageLink><section className="portal-card"><h2>Classroom helper</h2>
    <details><summary>Which work still needs feedback?</summary>
      {view.work.flatMap(w => Object.entries(w.pupils).filter(([, r]) => r.latest && !r.feedback).map(([id]) =>
        <p key={w.id + id}><PageLink href={base + '/student/' + id}>{view.roster![id]} · {w.title}</PageLink></p>))}
      {!view.work.some(w => Object.values(w.pupils).some(r => r.latest && !r.feedback)) && <p>All submitted work has been reviewed.</p>}</details>
    <details><summary>Who has an outstanding assignment?</summary>{view.work.flatMap(w =>
      Object.entries(w.pupils).filter(([, r]) => !r.version).map(([id]) => <p key={w.id + id}>{view.roster![id]} · {w.title} · {w.due}</p>))}
      {!view.work.some(w => Object.values(w.pupils).some(r => !r.version)) && <p>No outstanding assignments.</p>}</details></section></>
  else if (section === 'materials' || section === 'rubrics') content = <ClassLibrary key={section} kind={section} items={view[section] ?? []} id={target} base={base} act={act} />
  else if (section === 'assign') content = <PublishWork token={token} collection={target}
    source={target === 'materials' || target === 'rubrics' ? view[target]?.find(i => i.id === step) : undefined} roster={view.roster!} onPublish={async data => {
    await act(data); navigate(base)
  }} />
  else if (section === 'evidence' && work?.pupils[step]?.report) content = <><button onClick={() => backTo(base + '/student/' + step)}>Back to learner</button>
    <TeacherReport token={work.pupils[step].report!} lang="en" /></>
  else if (section === 'student' && view.roster?.[target]) content = <><PageLink href={base + '/reports'}>All learners</PageLink>
    <h2>{view.roster[target]}</h2><SupportNote key={target} pupil={target} initial={view.notes?.[target] ?? ''} act={act} />
    {view.work.filter(w => w.pupils[target]).map(w => <TeacherWork key={w.id + target + w.pupils[target].version} work={w} row={w.pupils[target]} pupil={target} base={base} act={act} />)}</>
  else content = <><nav className="portal-actions"><PageLink href={base}>Today</PageLink><PageLink href={base + '/reports'}>Reports</PageLink><PageLink href={base + '/assign'}>Set work</PageLink><PageLink href={base + '/materials'}>Materials</PageLink><PageLink href={base + '/rubrics'}>Rubrics</PageLink><PageLink href={base + '/support'}>Support cards</PageLink><PageLink href={base + '/helper'}>Classroom helper</PageLink></nav>
    <section className="portal-card"><h2>{section === 'reports' ? 'Class reports' : 'Today'}</h2>
      {Object.entries(view.roster!).map(([id, name]) => <p key={id}><PageLink href={base + '/student/' + id}>{name}</PageLink> · {
        view.work.filter(w => w.pupils[id]?.version).length} submitted / {view.work.filter(w => w.pupils[id]).length} assigned</p>)}
    </section></>
  return <div className="student-home lesson-shell"><header className="portal-actions demo-bar">
    <PageLink href={base}>Demo classroom{view ? ' · ' + view.role + ' · ' + view.name : ''}</PageLink>
    <button onClick={() => setReload(n => n + 1)}>Refresh classroom</button><PageLink href="#demo">Demo roles</PageLink>
  </header><div className="portal-content">{error && view && <p role="alert">{error}</p>}{content}</div></div>
}
export function DemoClassroom({ route }: { route: string }) {
  const token = route.split('/')[1]
  return token ? <ClassroomView key={token} token={token} route={route} /> : <DemoLobby />
}
