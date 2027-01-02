import { useCallback, useEffect, useRef, useState } from 'react'
import { apiRequest, ReadingError, type Lang } from '../EvidenceReading/reading-api'
import { FamilyPrompts, type Intent } from './FamilySchool'
import type { WorkInquiry, WritingDesk } from './FamilyWork'
import { useFamilyRelease } from './FamilyRelease'
import './school-inbox.css'

const root = '/api/pilot/threads'
const topics = { reading: ['Reading', '閱讀'], homework: ['Homework', '家課'], meeting: ['Meeting', '會面'] }
const templates = { facts: ['Class facts', '班級概況'], levels: ['Two levels', '分層短文'], worksheet: ['Worksheet', '工作紙'],
  lesson: ['Mini lesson', '短課'], notice: ['Family notice', '家長通知'] }
const purposes = [
  { title: ['Review progress', '回顧進度'], kinds: ['facts'] },
  { title: ['Teach a lesson', '課堂教學'], kinds: ['levels', 'worksheet', 'lesson'] },
  { title: ['Contact a family', '家校溝通'], kinds: ['notice'] },
] as const
type Topic = keyof typeof topics
type Message = { id: number; topic: Topic; text: string; at: number; mine: boolean }
type Thread = { id: string; contact: string; learnerId: string; classId: string; messages: Message[]; unread: number;
  needsReply: boolean; note: { text: string; version: number } }
type Draft = { draft: string; sources: string[] }
type Props = { role: string; lang: Lang }

type InboxProps = Props & { userId: string; inquiry?: WorkInquiry; explicitContact?: boolean }

export function TeacherInbox({ role, lang, userId, inquiry, explicitContact }: InboxProps) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const preparing = role === 'teacher' && history.state?.lessonPreparation === true
  const [threads, setThreads] = useState<Thread[]>([])
  const [selected, select] = useState('')
  const [error, setError] = useState(false)
  const reading = useFamilyRelease<{ releasedItems: { version: number }[] }>(inquiry?.kind === 'reading'
    ? '/api/pilot/children/' + encodeURIComponent(inquiry.learnerId) + '/week' : undefined)
  const writing = useFamilyRelease<WritingDesk>(inquiry?.kind === 'writing' ? '/api/pilot/writing' : undefined)
  const source = inquiry?.kind === 'writing' ? writing : reading
  const pending = !!inquiry && !source.data && !source.error
  const valid = !inquiry || (inquiry.kind === 'reading'
    ? !!reading.data && !!inquiry.releaseTag && reading.etag === inquiry.releaseTag
    : writing.data?.userId === userId && writing.data.works.some(work => work.id === inquiry.workId &&
      work.learnerId === inquiry.learnerId && work.versions.some(v => v.version === inquiry.version)))
  const firstLoad = useRef(true)
  const sequence = useRef(0)
  const close = useCallback(() => { sequence.current++; setThreads([]); select(''); setError(true) }, [])
  const refresh = useCallback(async () => {
    const request = ++sequence.current
    try {
      const { threads: data } = await apiRequest<{ threads: Thread[] }>(root)
      if (request !== sequence.current) return
      setError(false)
      const candidates = inquiry ? data.filter(row => row.learnerId === inquiry.learnerId &&
        (!inquiry.classId || inquiry.classId === row.classId) && (!inquiry.threadId || inquiry.threadId === row.id)) : data
      const autoSelect = firstLoad.current && candidates.length > 0 && (inquiry
        ? candidates.length === 1 && !!(inquiry.classId || inquiry.threadId) : !explicitContact && !preparing)
      firstLoad.current = false
      setThreads(candidates)
      select(id => candidates.some(row => row.id === id) ? id : autoSelect ? candidates[0].id : '')
    } catch { if (request === sequence.current) close() }
  }, [inquiry, explicitContact, preparing, close])
  useEffect(() => {
    const check = () => { if (!document.hidden) void refresh() }
    check()
    const timer = setInterval(check, 15000)
    document.addEventListener('visibilitychange', check)
    return () => { clearInterval(timer); sequence.current++; document.removeEventListener('visibilitychange', check) }
  }, [refresh])
  const current = threads.find(item => item.id === selected)
  return <section className="school-inbox">
    <header><h1>{preparing ? t('Lesson preparation', '備課') : t('School inbox', '校內信箱')}</h1>
      <button onClick={() => {
        if (inquiry) source.retry()
        void refresh()
      }}>{t('Refresh inbox', '更新信箱')}</button>
    </header>
    <p>{preparing ? t('Choose an authorised conversation to set the class and family. Changing contact clears unsent drafts.',
      '請先選擇已獲授權的對話，以確認班別及家庭。轉換聯絡人會清除未送出的草稿。')
      : t('Messages stay in this school inbox. No email or phone notifications.', '訊息僅在校內信箱顯示，不會寄出電郵或手機通知。')}</p>
    {error && <p role="alert">{t('Unable to open this inbox. Check your connection and access.', '未能開啟信箱。請檢查網絡及權限。')}</p>}
    {!valid && !pending && <p role="status">{t('This shared work is no longer available. Reopen the family catalogue.', '這份分享作品已無法核實，請重新開啟家庭作品目錄。')}</p>}
    {valid && !error && <><label className="inbox-contact">{t('Contact', '聯絡人')}<select value={selected} onChange={e => select(e.target.value)}>
      <option value="">{t('Choose a contact', '選擇聯絡人')}</option>
      {threads.map(row => <option key={row.id} value={row.id}>{row.contact} · {row.learnerId} · {row.classId} · {row.unread} {t('unread','未讀')}{row.needsReply && t(' · Reply due',' · 待回覆')}</option>)}
    </select></label>
    {!firstLoad.current && !threads.length && <p role="status">{t('No authorised contact is available.', '暫無已獲授權的聯絡人。')}</p>}
    {!current && threads.length > 0 && <ul className="inbox-identities">{threads.map(row =>
      <li key={row.id}>{row.learnerId} · {row.classId} · {row.contact}</li>)}</ul>}</>}
    {current && (valid || pending) && <div hidden={!valid}>
      <Conversation key={current.id} initialTopic={inquiry?.kind === 'writing' ? 'homework' : 'reading'} row={current} lang={lang} role={role} refresh={refresh} close={close} /></div>}
  </section>
}

function Conversation({ row, lang, role, initialTopic, refresh, close }: Props & { initialTopic: Topic; row: Thread; refresh: () => Promise<void>; close: () => void }) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const index = lang === 'en' ? 0 : 1
  const [note, setNote] = useState(row.note)
  const [text, setText] = useState('')
  const [intent, setIntent] = useState<Intent>('question')
  const [topic, setTopic] = useState<Topic>(initialTopic)
  const [preview, setPreview] = useState('')
  const [kind, setKind] = useState('facts')
  const [prepared, setDraft] = useState<(Draft & { lang: Lang })>()
  const draft = prepared?.lang === lang ? prepared : undefined
  const composer = useRef<HTMLTextAreaElement>(null)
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
  return <div className="inbox-layout">
    {role === 'teacher' && <section className="pilot-paper inbox-prep" aria-label={t('Preparation tools','備課工具')}>
      <div className="inbox-prep-tools">
        <label>{t('Prepare for class','選擇內容')}<select disabled={busy} value={kind} onChange={e => {
          setKind(e.target.value)
          setDraft(undefined)
        }}>
          {purposes.map(group => <optgroup key={group.title[0]} label={group.title[index]}>
            {group.kinds.map(key => <option key={key} value={key}>{templates[key][index]}</option>)}
          </optgroup>)}
        </select></label>
        <button disabled={busy} onClick={() => perform(async () => {
          setDraft(undefined)
          const result = await apiRequest<Draft>('/api/pilot/teacher-drafts', { threadId: row.id, lang, kind })
          if (alive.current) setDraft({ ...result, lang })
        })}>{t('Prepare draft','產生草稿')}</button>
      </div>
      <div>
        <strong className="inbox-identity">{row.classId} · {kind === 'facts' ? t('Teacher view only', '只供教師查看') :
          kind === 'notice' ? row.learnerId + ' · ' + row.contact : t('Classroom practice', '課堂練習')}</strong>
        <p>{t('Drafts stay here until you leave or change contact. Nothing is sent automatically.',
          '草稿只保留至離開此頁或轉換聯絡人，不會自動送出。')}</p>
      </div>
      {draft && <div className="inbox-draft" aria-live="polite">
        <p>{draft.draft}</p><small>{t('Source','資料來源')} · {draft.sources.join(' · ')}</small>
        {kind !== 'facts' && !preview && <>
          <button disabled={busy || !!text} onClick={() => {
            setText(draft.draft)
            composer.current?.focus()
          }}>{t('Use in message','放入訊息')}</button>
          {text && <small>{t('Clear your message first to use a draft.', '如要使用草稿，請先清空訊息內容。')}</small>}
        </>}
      </div>}
    </section>}
    <section className="pilot-paper">
      <h2>{t('Write to ','寫給 ')}{row.contact}</h2>
      <strong className="inbox-identity">{row.classId} · {row.learnerId} · {row.contact} · {topics[topic][index]}</strong>
      {topic === 'meeting' && <p className="inbox-guidance">{t('This sends a request. A meeting time still needs to be agreed.', '這是會面請求，時間仍需雙方確認。')}</p>}
      {preview ? <>
        <p>{text.trim()}</p>
        <div className="inbox-actions"><button disabled={busy} onClick={() => setPreview('')}>{t('Edit','修改')}</button>
        <button className="pilot-primary" disabled={busy} onClick={() => perform(async () => {
          await apiRequest(url + '/messages', { requestId: preview, topic, text, confirmed: true })
          setPreview(''); setText(''); setStatus(t('Message sent.', '訊息已送出。')); await refresh()
        })}>{t('Confirm and send','確認送出')}</button></div>
      </> : <>
        {role === 'guardian' && <FamilyPrompts intent={intent} choose={next => {
          setIntent(next)
          if (next === 'meeting') setTopic('meeting')
          else if (next === 'home') setTopic('homework')
          else if (topic === 'meeting') setTopic('reading')
        }} />}
        <label>{t('Topic','主題')}<select value={topic} onChange={e => {
          const next = e.target.value as Topic
          setTopic(next)
          if (next === 'meeting') setIntent('meeting')
          else if (intent === 'meeting' || (intent === 'home' && next !== 'homework')) setIntent('question')
        }}>
          {Object.entries(topics).map(([key, labels]) => <option key={key} value={key}>{labels[index]}</option>)}
        </select></label>
        <label>{t('Message text','訊息內容')}<textarea ref={composer} rows={5} maxLength={1500}
          placeholder={role === 'guardian' ? undefined : topic === 'meeting' ? t('What would you like to discuss? When are you free?', '希望討論甚麼？何時方便會面？')
            : topic === 'homework' ? t('What went well? Where did you get stuck?', '哪部分很順利？哪裏遇到困難？')
              : t('Share a reading moment or ask a question.', '分享閱讀時的發現，或提出問題。')} value={text} onChange={e => setText(e.target.value)} /></label>
        <button className="pilot-primary" disabled={busy || !text.trim()} onClick={() => setPreview(crypto.randomUUID())}>{t('Preview message','預覽訊息')}</button>
      </>}
    </section>
    <article className="pilot-paper">
      <h2>{t('Messages so far', '往來訊息')}</h2>
      <strong>{row.contact} · {row.learnerId}</strong>
      <p>{row.unread} {t('unread', '未讀')}{row.needsReply && t(' · Reply due', ' · 待回覆')}</p>
      {!row.messages.length && <p>{t('No messages yet.', '未有訊息。')}</p>}
      {row.messages.map(m => <div key={m.id} className={m.mine ? 'inbox-out' : 'inbox-in'}>
        <small>{m.mine ? t('You', '你') : row.contact} · {topics[m.topic][index]} · {new Date(m.at).toLocaleString(lang === 'en' ? 'en-HK' : 'zh-HK', { timeZone: 'Asia/Hong_Kong' })}</small>
        <p>{m.text}</p></div>)}
      {row.unread > 0 && <button disabled={busy} onClick={() => perform(async () => {
        await apiRequest(url + '/read', { through: row.messages.at(-1)!.id }); await refresh()
      })}>{t('Mark as read','標記為已讀')}</button>}
    </article>
    <section className="pilot-paper">
      <h2>{t('For you only', '僅供自己查看')}</h2>
      <label>{t('Private meeting note','私人會面筆記')}<textarea disabled={busy} value={note.text} maxLength={2000} onChange={e => setNote({...note,text:e.target.value})} /></label>
      <small>{t('Only you can read this note. It will not be sent.', '只有你能閱讀，不會送出。')}</small>
      <button disabled={busy} onClick={() => perform(async () => {
        setNote(await apiRequest<Thread['note']>(url + '/note', { text: note.text, expectedVersion: note.version }, undefined, { method: 'PUT' }))
        setStatus(t('Private note saved.', '私人筆記已儲存。'))
      })}>{t('Save note', '儲存筆記')}</button>
    </section>
    <p role="status">{status}</p>
  </div>
}
