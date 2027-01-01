import { useState } from 'react'
import { useLocale } from '../../lib/locale'

export function FamilySchool({ recordKey }: { recordKey: string }) {
  const { t } = useLocale()
  const [note, setNote] = useState(() => sessionStorage.getItem(recordKey) ?? '')
  const [status, setStatus] = useState<'copied' | 'manual' | ''>('')
  return <section className="portal-card classroom-form"><h2>{t('School', '學校')}</h2>
    <p>{t('Prepare a question for a meeting with Ms Lee in the demo classroom.', '準備一個問題，與示範課室的李老師見面時提出。')}</p>
    <label>{t('Meeting note', '見面備忘')} <textarea rows={4} value={note} maxLength={1000} onChange={e => {
      sessionStorage.setItem(recordKey, e.target.value); setNote(e.target.value); setStatus('')
    }} /></label>
    <button disabled={!note.trim()} onClick={async () => {
      try { await navigator.clipboard.writeText(note); setStatus('copied') }
      catch { setStatus('manual') }
    }}>{t('Copy meeting note', '複製見面備忘')}</button><p role="status">{status === 'copied' ? t('Meeting note copied.', '已複製見面備忘。')
      : status === 'manual' && t('Select the note above to copy it.', '請選取上方的備忘再複製。')}</p>
  </section>
}
