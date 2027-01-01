import { useEffect, useRef, useState } from 'react'
import { apiRequest, ReadingError, type Lang } from '../EvidenceReading/reading-api'
import './school-inbox.css'

const root = '/api/pilot/threads'
const topics = { reading: ['Reading', '閱讀'], homework: ['Homework', '家課'], meeting: ['Meeting', '會面'] }
const templates = { facts: ['Class facts', '班級概況'], levels: ['Two levels', '分層短文'], worksheet: ['Worksheet', '工作紙'],
  lesson: ['Mini lesson', '短課'], notice: ['Family notice', '家長通知'] }
type Topic = keyof typeof topics
type Message = { id: number; topic: Topic; text: string; at: number; mine: boolean }
type Thread = { id: string; contact: string; learnerId: string; classId: string; messages: Message[]; unread: number;
  needsReply: boolean; note: { text: string; version: number } }
type Draft = { draft: string; sources: string[] }
type Props = { role: string; lang: Lang }

export function TeacherInbox({ role, lang }: Props) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const [threads, setThreads] = useState<Thread[]>([])
  const [selected, select] = useState('')
  const [error, setError] = useState(false)
  const sequence = useRef(0)
  function close() { sequence.current++; setThreads([]); select(''); setError(true) }
  async function refresh() {
    const request = ++sequence.current
    try {
      const { threads: data } = await apiRequest<{ threads: Thread[] }>(root)
      if (request !== sequence.current) return
      setError(false)
      setThreads(data)
      select(id => data.some(row => row.id === id) ? id : data[0]?.id ?? '')
    } catch { if (request === sequence.current) close() }
  }
  useEffect(() => {
    const check = () => { if (!document.hidden) void refresh() }
    check()
    const timer = setInterval(check, 15000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(timer); sequence.current++; document.removeEventListener('visibilitychange', check) }
  }, [])
  const current = threads.find(item => item.id === selected)
  return <section className="school-inbox">
    <h1>{t('School inbox', '校內信箱')}</h1>
    <p>{t('Messages stay in this school inbox. No email or phone notifications.', '訊息僅在校內信箱顯示，不會寄出電郵或手機通知。')}</p>
    <button onClick={refresh}>{t('Refresh inbox', '更新信箱')}</button>
    {error && <p role="alert">{t('Unable to open this inbox. Check your connection and access.', '未能開啟信箱。請檢查網絡及權限。')}</p>}
    {current && <><label>{t('Contact', '聯絡人')}<select value={selected} onChange={e => select(e.target.value)}>
      {threads.map(row => <option key={row.id} value={row.id}>{row.contact} · {row.learnerId} · {row.classId} · {row.unread} {t('unread','未讀')}{row.needsReply && t(' · Reply due',' · 待回覆')}</option>)}
    </select></label>
    <Conversation key={current.id} row={current} lang={lang} role={role} refresh={refresh} close={close} /></>}
  </section>
}

function Conversation({ row, lang, role, refresh, close }: Props & { row: Thread; refresh: () => Promise<void>; close: () => void }) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const index = lang === 'en' ? 0 : 1
  const [note, setNote] = useState(row.note)
  const [text, setText] = useState('')
  const [topic, setTopic] = useState<Topic>('reading')
  const [preview, setPreview] = useState('')
  const [kind, setKind] = useState('facts')
  const [draft, setDraft] = useState<Draft>()
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const url = root + '/' + row.id
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  async function perform(job: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    setStatus('')
    try { await job() } catch (err) {
      if (!alive.current) return
      if (err instanceof ReadingError && [401, 403, 404].includes(err.status)) close()
      else setStatus(err instanceof ReadingError && err.status === 409
        ? t('Another change was saved. Reopen the conversation before editing.', '已有更新，請重新開啟對話後再編輯。')
        : t('Could not save. Check your connection and retry.', '未能儲存，請檢查網絡後重試。'))
    } finally { setBusy(false) }
  }
  return <>
    <article className="pilot-paper">
      <h2>{row.contact} · {row.learnerId}</h2>
      <p>{row.unread} {t('unread', '未讀')}{row.needsReply && t(' · Reply due', ' · 待回覆')}</p>
      {!row.messages.length && <p>{t('No messages yet.', '未有訊息。')}</p>}
      {row.messages.map(m => <div key={m.id} className={m.mine ? 'inbox-out' : 'inbox-in'}>
        <small>{m.mine ? t('You', '你') : row.contact} · {topics[m.topic][index]} · {new Date(m.at).toLocaleString(lang === 'en' ? 'en-HK' : 'zh-HK', { timeZone: 'Asia/Hong_Kong' })}</small>
        <p>{m.text}</p></div>)}
      {row.unread > 0 && <button disabled={busy} onClick={() => perform(async () => {
        await apiRequest(url + '/read', { through: row.messages.at(-1)!.id }); await refresh()
      })}>{t('Mark as read','標記為已讀')}</button>}
    </article>
    {role === 'teacher' && <section className="pilot-paper">
      <h2>{t('Lesson preparation','備課')}</h2>
      <label>{t('Prepare for class','選擇內容')}<select disabled={busy} value={kind} onChange={e => { setKind(e.target.value); setDraft(undefined) }}>
        {Object.entries(templates).map(([key, labels]) => <option key={key} value={key}>{labels[index]}</option>)}
      </select></label>
      <button disabled={busy} onClick={() => perform(async () => {
        setDraft(await apiRequest<Draft>('/api/pilot/teacher-drafts', { threadId: row.id, lang, kind }))
      })}>{t('Prepare draft','產生草稿')}</button>
      {draft && <div><p>{draft.draft}</p><small>{t('Source','資料來源')} · {draft.sources.join(' · ')}</small>
        {kind !== 'facts' && !preview && <button disabled={busy || !!text} onClick={() => setText(draft.draft)}>{t('Use in message','放入訊息')}</button>}</div>}
    </section>}
    <section className="pilot-paper">
      <h2>{t('Write to ','寫給 ')}{row.contact}</h2>
      {preview ? <>
        <strong>{row.learnerId} · {row.contact} · {topics[topic][index]}</strong><p>{text.trim()}</p>
        <button disabled={busy} onClick={() => setPreview('')}>{t('Edit','修改')}</button>
        <button className="pilot-primary" disabled={busy} onClick={() => perform(async () => {
          await apiRequest(url + '/messages', { requestId: preview, topic, text, confirmed: true })
          setPreview(''); setText(''); setStatus(t('Message sent.', '訊息已送出。')); await refresh()
        })}>{t('Confirm and send','確認送出')}</button>
      </> : <>
        <label>{t('Topic','主題')}<select value={topic} onChange={e => setTopic(e.target.value as Topic)}>
          {Object.entries(topics).map(([key, labels]) => <option key={key} value={key}>{labels[index]}</option>)}
        </select></label>
        <label>{t('Message text','訊息內容')}<textarea maxLength={1500} value={text} onChange={e => setText(e.target.value)} /></label>
        <button disabled={busy || !text.trim()} onClick={() => setPreview(crypto.randomUUID())}>{t('Preview message','預覽訊息')}</button>
      </>}
    </section>
    <section className="pilot-paper">
      <label>{t('Private meeting note','私人會面筆記')}<textarea disabled={busy} value={note.text} maxLength={2000} onChange={e => setNote({...note,text:e.target.value})} /></label>
      <small>{t('Only you can read this note. It will not be sent.', '只有你能閱讀，不會送出。')}</small>
      <button disabled={busy} onClick={() => perform(async () => {
        setNote(await apiRequest<Thread['note']>(url + '/note', { text: note.text, expectedVersion: note.version }, undefined, { method: 'PUT' }))
        setStatus(t('Private note saved.', '私人筆記已儲存。'))
      })}>{t('Save note', '儲存筆記')}</button>
    </section>
    <p role="status">{status}</p>
  </>
}
