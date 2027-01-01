import { useState } from 'react'
import { useLocale } from '../../lib/locale'

export type Intent = 'home' | 'question' | 'news' | 'meeting'

// Prompts only guide drafting. They are never included in the note or message.
export function FamilyPrompts({ intent, choose }: { intent: Intent; choose: (next: Intent) => void }) {
  const { t } = useLocale()
  const prompts = {
    home: [t('What happens at home', '在家情況'), t('Which part was difficult? What helped, even a little?', '哪部分有困難？甚麼方法有一點幫助？')],
    question: [t('A question', '提問'), t('What would you like to ask the teacher?', '你想請教老師甚麼？')],
    news: [t('Good news', '好消息'), t('What went well? What helped?', '哪件事進展順利？甚麼方法有幫助？')],
    meeting: [t('Ask for a meeting', '請求會面'), t('What would you like to discuss? When are you free?', '希望討論甚麼？何時方便會面？')],
  }
  return <>
    <div className="family-prompts" role="group" aria-label={t('What is it about?', '想談甚麼？')}>
      {(Object.keys(prompts) as Intent[]).map(key => <button key={key} type="button" aria-pressed={intent === key}
        onClick={() => choose(key)}>{prompts[key][0]}</button>)}
    </div>
    <p>{prompts[intent][1]}</p>
  </>
}

export function FamilySchool({ recordKey }: { recordKey: string }) {
  const { t } = useLocale()
  const [intent, setIntent] = useState<Intent>('question')
  const [note, setNote] = useState(() => sessionStorage.getItem(recordKey) ?? '')
  const [status, setStatus] = useState<'copied' | 'manual' | ''>('')
  return <section className="class-studio">
    <h1>{t('School', '學校')}</h1>
    <p>{t('Prepare a question for a meeting with Ms Lee in the demo classroom.', '準備一個問題，與示範課室的李老師見面時提出。')}</p>
    <div className="class-pair family-contact">
      <section className="portal-card classroom-form">
        <h2>{t('Prepare for a conversation', '準備會面')}</h2>
        <FamilyPrompts intent={intent} choose={setIntent} />
        <label>{t('Meeting note', '見面備忘')} <textarea rows={5} value={note} maxLength={1000} onChange={e => {
          sessionStorage.setItem(recordKey, e.target.value); setNote(e.target.value); setStatus('')
        }} /></label>
        <small>{t('Saved in this tab only. Nothing is sent to school.', '只暫存於此分頁，不會發送給學校。')}</small>
        <button className="class-primary" disabled={!note.trim()} onClick={async () => {
          try { await navigator.clipboard.writeText(note); setStatus('copied') }
          catch { setStatus('manual') }
        }}>{t('Copy meeting note', '複製見面備忘')}</button>
        <p role="status">{status === 'copied' ? t('Meeting note copied.', '已複製見面備忘。')
          : status === 'manual' && t('Select the note above to copy it.', '請選取上方的備忘再複製。')}</p>
      </section>
      <aside className="portal-card classroom-form">
        <h2>{t('Private note preview', '私人備忘預覽')}</h2>
        {note.trim() ? <p className="draft-text">{note}</p> :
          <p>{t('Your note will appear here as you write.', '輸入備忘時，可在此預覽。')}</p>}
      </aside>
    </div>
  </section>
}
