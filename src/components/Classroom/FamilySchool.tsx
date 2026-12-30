import { useState } from 'react'

export function FamilySchool({ recordKey }: { recordKey: string }) {
  const [note, setNote] = useState(() => sessionStorage.getItem(recordKey) ?? '')
  const [status, setStatus] = useState('')
  return <section className="portal-card classroom-form"><h2>School</h2>
    <p>Prepare a question for a meeting with Ms Lee in the demo classroom.</p>
    <label>Meeting note <textarea rows={4} value={note} maxLength={1000} onChange={e => {
      sessionStorage.setItem(recordKey, e.target.value); setNote(e.target.value); setStatus('')
    }} /></label>
    <button disabled={!note.trim()} onClick={async () => {
      try { await navigator.clipboard.writeText(note); setStatus('Meeting note copied.') }
      catch { setStatus('Select the note above to copy it.') }
    }}>Copy meeting note</button><p role="status">{status}</p>
  </section>
}
