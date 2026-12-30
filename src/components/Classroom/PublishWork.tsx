import { useState } from 'react'
import { shortEmail } from '../../lib/writing-tasks'
import { cityLesson, readingLessons } from '../../lib/reading-lessons'
import type { Kind, LibraryItem } from './demo-api'

const templates: Record<Kind, { title: string; prompt: string; rubric: string }> = {
  reading: { title: 'A New City', prompt: 'Select evidence from the story and explain your choice.', rubric: 'Link the evidence to the question.' },
  check: { title: 'On the Ferry', prompt: 'Open the reading and choose “Try an independent question”. Finish or explicitly leave the check before submitting.', rubric: 'Record independent attempts and requests for help separately.' },
  writing: { title: 'A place I remember', prompt: 'Write a short account of a place you remember for a new classmate.', rubric: 'Describe the place, order the events and include one concrete detail.' },
  words: { title: 'Places in a city', prompt: 'Use bench and park in two sentences about a place you know.', rubric: 'Use each word in context.' },
}
interface Props { source?: LibraryItem; collection?: string; token: string; roster: Record<string, string>; onPublish: (data: object) => Promise<void> }
export function PublishWork({ token, roster, source, collection, onPublish }: Props) {
  const [kind, setKind] = useState<Kind>('writing')
  const key = (k: Kind) => 'lexiguide.demo.publish.' + token + '.' + k + '.' + (source?.id ?? '')
  const load = (k: Kind) => JSON.parse(sessionStorage.getItem(key(k)) ?? 'null') ?? { ...templates[k], rubric: collection === 'rubrics' ? source?.text ?? templates[k].rubric : templates[k].rubric, pupil: 'all', due: '' }
  const [form, setForm] = useState(load(kind))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  function update(name: string, value: string) {
    const next = { ...form, [name]: value }
    if (name === 'pack' && readingLessons.some(lesson => lesson.title === form.title)) {
      next.title = readingLessons.find(lesson => lesson.pack === value)?.title ?? form.title
    }
    if (name === 'writingTask') {
      const template = value === shortEmail.writingTask ? shortEmail : templates.writing
      next.title = template.title
      next.prompt = template.prompt
      next.rubric = collection === 'rubrics' && source ? source.text : template.rubric
    }
    sessionStorage.setItem(key(kind), JSON.stringify(next)); setForm(next)
  }
  return <form className="portal-card classroom-form" onSubmit={async e => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try { await onPublish({ action: 'publish', ...form, kind, ...(source ? { [collection === 'materials' ? 'materialId' : 'rubricId']: source.id } : {}) }); sessionStorage.removeItem(key(kind)) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not publish.') }
    finally { setBusy(false) }
  }}>
    <h2>Set work</h2>{source && <p>From the class library · {source.title}</p>}<label>Activity <select value={kind} onChange={e => {
      const k = e.target.value as Kind
      setKind(k); setForm(load(k))
    }}>{Object.keys(templates).map(k => <option key={k}>{k}</option>)}</select></label>
    {kind === 'writing' && <label>Writing task <select value={form.writingTask ?? ''} onChange={e => update('writingTask', e.target.value)}>
      <option value="">Personal account · {templates.writing.title}</option>
      <option value={shortEmail.writingTask}>Short email · {shortEmail.title}</option>
    </select></label>}
    {kind === 'reading' && <label>Story <select value={form.pack ?? cityLesson.pack} onChange={e => update('pack', e.target.value)}>
      {readingLessons.map(lesson => <option key={lesson.pack} value={lesson.pack}>{lesson.title}</option>)}
    </select></label>}
    <label>Title <input required maxLength={100} value={form.title} onChange={e => update('title', e.target.value)} /></label>
    <label>Instructions <textarea required maxLength={1000} value={form.prompt} onChange={e => update('prompt', e.target.value)} /></label>
    <label>Success criteria <textarea required maxLength={500} value={form.rubric} onChange={e => update('rubric', e.target.value)} /></label>
    <label>Assign to <select value={form.pupil} onChange={e => update('pupil', e.target.value)}><option value="all">Whole class</option>
      {Object.entries(roster).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
    <label>Due date <input type="date" value={form.due} required onChange={e => update('due', e.target.value)} /></label>
    {error && <p role="alert">{error}</p>}
    <button disabled={busy}>Publish assignment</button>
  </form>
}
