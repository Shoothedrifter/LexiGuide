import { useState } from 'react'
import type { LibraryItem } from './demo-api'
import { PageLink } from '../Student/StudentNav'
import { navigate } from '../../lib/student-navigation'

interface Props {
  kind: 'materials' | 'rubrics'
  items: LibraryItem[]
  base: string
  id?: string
  act: (command: object) => Promise<void>
}
export function ClassLibrary({ kind, items, base, id, act }: Props) {
  const library = base + '/' + kind
  const item = items.find(i => i.id === id)
  const key = library + '.draft'
  const [draft, setDraft] = useState<{ title: string; text: string }>(() => JSON.parse(sessionStorage.getItem(key) ?? 'null') ?? { title: '', text: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  function update(next: typeof draft) { setDraft(next); sessionStorage.setItem(key, JSON.stringify(next)) }
  const label = kind === 'rubrics' ? 'Rubrics' : 'Materials'
  return <section className="portal-card classroom-form">
    <PageLink href={item ? library : base}>{item ? 'Back to ' + label : 'Teacher Today'}</PageLink>
    {item ? <><h2>{item.title}</h2><p className="draft-text">{item.text}</p>
      <PageLink href={base + '/assign/' + kind + '/' + item.id}>Set work with this {kind === 'rubrics' ? 'rubric' : 'material'}</PageLink>
      <button onClick={() => { update({ title: item.title + ' (copy)', text: item.text }); navigate(library) }}>Copy and edit</button></> :
      <><h2>{label}</h2>{items.map(i => <p key={i.id}><PageLink href={library + '/' + i.id}>{i.title}</PageLink></p>)}
        <form className="classroom-form" onSubmit={async e => {
          e.preventDefault()
          if (busy) return
          setBusy(true)
          try { await act({ action: kind === 'rubrics' ? 'rubric' : 'material', ...draft }); update({ title: '', text: '' }); setError('') }
          catch (e) { setError(e instanceof Error ? e.message : 'Could not save.') }
          finally { setBusy(false) }
        }}><label>Library title<input maxLength={100} required value={draft.title} onChange={e => update({ ...draft, title: e.target.value })} /></label>
          <label>{kind === 'rubrics' ? 'Criteria' : 'Fictional classroom text'}<textarea maxLength={1000} required value={draft.text} onChange={e => update({ ...draft, text: e.target.value })} /></label>
          <button disabled={busy}>Save to library</button></form>{error && <p role="alert">{error}</p>}</>}
  </section>
}
