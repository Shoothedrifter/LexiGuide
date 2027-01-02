import { useEffect, useRef, useState } from 'react'
import { useLocale } from '../../lib/locale'
import { uiText } from '../../lib/ui-copy'
import { customWritingIds } from '../../lib/learner-work'
import { navigate } from '../../lib/student-navigation'
import { minimumStoryWords, personalTasks, shortEmail } from '../../lib/writing-tasks'
import { demoRequest, type Seat, type View } from '../Classroom/demo-api'
import { PageLink } from '../Student/StudentNav'
import { createPrompt, personalWritingKey, readPrompt, resumeWriting, WritingStudio } from './WritingStudio'

type ReturnPoint = { owner: string; id: string; genre: string; drafts: boolean }

// Only restore a personal task on a return from that editor or via browser Back.
// No classroom links, role tokens, prompts or responses belong in this bookmark.
function returnPoint(owner: string): ReturnPoint | undefined {
  const previous = history.state?.writingReturn as ReturnPoint | undefined
  if (previous?.owner === owner) return previous
  const from = /^#write\/task\/([^/]+)\//.exec(history.state?.studentFrom ?? '')
  if (!from) return
  try {
    const last = JSON.parse(sessionStorage.getItem('lexiguide.writing.return') ?? 'null')
    if (last?.owner === owner && last.id === from[1]) return last
  } catch { /* A missing bookmark must not block the writing catalogue. */ }
}

export function CustomWriting({ id, step }: { id: string; step: string }) {
  const { t } = useLocale()
  const recordKey = personalWritingKey(id)
  const task = readPrompt(recordKey)
  if (!task) return <main><h1>{t('Task unavailable', '無法開啟題目')}</h1><PageLink href="#write">{t('All writing tasks', '所有寫作任務')}</PageLink></main>
  return <WritingStudio title={step === 'understand' ? t('My own prompt', '自填題目') : task.prompt} prompt={task.prompt} audience={task.audience}
    recordKey={recordKey} base={'#write/task/' + id} back="#write" step={step} />
}

export function WritingCatalogue() {
  const { t, lang } = useLocale()
  const copy = uiText(lang)
  const prefix = personalWritingKey('')
  const [returned, markReturned] = useState(() => returnPoint(prefix))
  const [genre, filter] = useState(returned?.genre ?? '')
  const [drafts, showDrafts] = useState(returned?.drafts ?? false)
  const [error, fail] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const [student, choose] = useState('')
  const [view, setView] = useState<View | null>()
  const seats: Seat[] = JSON.parse(sessionStorage.getItem('lexiguide.demo.roles') ?? '[]')
  const students = seats.filter(s => s.role === 'student')
  // Only open a demo student's work after that role has been explicitly chosen.
  useEffect(() => {
    if (!student) return
    let active = true
    demoRequest<View>(student).then(data => {
      if (active) setView(data.role === 'student' ? data : null)
    }).catch(() => { if (active) setView(null) })
    return () => { active = false }
  }, [student])
  const genres: Record<string, string> = {
    story: t('Story', '故事'), journal: t('Journal', '日誌'), email: t('Short email', '短電郵'), own: t('My prompt', '自填題目'),
    class: t('Class writing', '課堂寫作'),
  }
  useEffect(() => {
    if (returned?.owner !== prefix) return
    const frame = requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('.writing-tile[data-returned=true]')?.focus()
    })
    return () => cancelAnimationFrame(frame)
  }, [prefix, returned])
  function remember(id: string, category = genre, saved = drafts) {
    const point: ReturnPoint = { owner: prefix, id, genre: category, drafts: saved }
    history.replaceState({ ...history.state, writingReturn: point }, '')
    try { sessionStorage.setItem('lexiguide.writing.return', JSON.stringify(point)) }
    catch { /* Saving a draft is independent of keeping its navigation bookmark. */ }
  }
  function resetReturn() {
    markReturned(undefined)
    history.replaceState({ ...history.state, writingReturn: null }, '')
  }
  const custom = customWritingIds().flatMap(id => {
    const task = readPrompt(prefix + id)
    return task ? [{ id, title: task.prompt, genre: task.genre ?? 'own', target: task.target }] : []
  })
  const personal = [...custom, ...Object.entries(personalTasks).map(([id, task]) => ({ id, genre: id, title: task.title, target: undefined }))]
    .map(task => {
      const key = prefix + task.id
      const step = resumeWriting(key)
      const edited = !!localStorage.getItem(key) && (!task.id.startsWith('custom-') || step !== 'understand')
      return { ...task, edited, href: '#write/task/' + task.id + '/' + step, status: edited ? copy(step) : t('Personal practice', '個人練習'),
        action: (edited ? t('Continue composing', '繼續寫作') : t('Compose', '開始寫作')) + ' · ' + task.title +
          (task.id === 'email' ? t(' (short email)', '（短電郵）') : '') }
    })
  const assigned = (view?.work ?? []).filter(w => w.kind === 'writing').map(w => {
    const row = Object.values(w.pupils)[0]
    return { id: w.id, title: w.title, genre: w.writingTask === shortEmail.writingTask ? 'email' : 'class',
      href: '#demo/' + student + '/work/' + w.id, target: undefined, edited: !!localStorage.getItem('lexiguide.demo.draft.' + student + '.' + w.id),
      status: view?.name + ' · ' + (row?.feedback ? t('Reviewed', '已批改') : row?.latest ? t('Submitted', '已提交') : t('Due ', '截止 ') + w.due),
      action: t('Open classwork', '開啟課堂作業') + ' · ' + w.title }
  })
  const all = [...assigned, ...personal]
  const results = all.filter(task => (!genre || genre === task.genre) && (!drafts || task.edited))
  function group(tasks: typeof all, label: string, isPersonal: boolean) {
    const visible = tasks.filter(task => results.includes(task))
    if (!visible.length) return null
    return <section className="writing-source" aria-label={label}>
      <h2>{label} <small>· {visible.length}</small></h2>
      <div className="study-grid">{visible.map(task => {
        const selected = isPersonal && returned?.owner === prefix && returned.id === task.id
        return <PageLink className="study-tile writing-tile" key={task.id} href={task.href} aria-label={task.action}
          data-returned={selected} onClick={event => {
            if (isPersonal && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) remember(task.id)
          }}>
          <small>{genres[task.genre]}{task.target && ' · ' + task.target + t(' words', ' 詞')}</small>
          <strong>{task.title}</strong><span>{task.status}</span>
        </PageLink>
      })}</div>
    </section>
  }
  return <>
    <header className="study-heading">
      <div><h1>{t('Writing tasks', '寫作任務')}</h1><p>{t('Choose a task, plan your ideas and write at your own pace.', '選一道題，整理構思，按自己的步伐寫作。')}</p></div>
      <div className="study-actions">
        <button className="study-primary" disabled={!results.length} onClick={() => {
          const task = results[Math.floor(Math.random() * results.length)]
          if (task.href.startsWith('#write/task/')) remember(task.id)
          navigate(task.href)
        }}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="3" width="18" height="18" rx="3" /><path d="M7 8h2m6 0h2m-6 4h2m-6 4h2m6 0h2" />
          </svg>{t('Draw one for me', '隨機抽題')}</button>
        <button onClick={() => dialog.current?.showModal()}>{t('My teacher’s task', '自填老師的題目')}</button>
      </div>
    </header>
    <dialog className="study-dialog" ref={dialog} aria-labelledby="prompt-title">
      <form onSubmit={event => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const prompt = String(data.get('prompt')).trim()
        if (!prompt) return
        try {
          const id = createPrompt({ prompt, genre: String(data.get('genre')), target: Number(data.get('target')) || undefined,
            audience: String(data.get('audience')).trim() || 'My class' })
          remember(id, genre === data.get('genre') ? genre : '', false)
          navigate('#write/task/' + id + '/understand')
        } catch { fail(true) }
      }}>
        <h2 id="prompt-title">{t('Type your teacher’s task', '輸入老師的題目')}</h2>
        <p>{t('This creates personal practice. Your teacher will not receive it.', '這只會建立個人練習，不會交給老師。')}</p>
        <label>{t('Task instructions', '題目要求')}<textarea name="prompt" rows={4} maxLength={1200} required /></label>
        <label>{t('Type of text', '文類')}<select name="genre">
          {['own', 'story', 'journal'].map(id => <option key={id} value={id}>{genres[id]}</option>)}
        </select></label>
        <label>{t('Reader (optional)', '讀者（選填）')}<input name="audience" maxLength={90} placeholder={t('My class', '班上同學')} /></label>
        <label>{t('Word target (optional)', '目標字數（選填）')}<input name="target" type="number" min={minimumStoryWords} max="6000" /></label>
        {error && <p role="alert">{copy('saveError')}</p>}
        <div className="study-actions"><button className="study-primary">{t('Start personal writing', '開始個人寫作')}</button>
          <button type="button" onClick={() => dialog.current?.close()}>{copy('cancel')}</button></div>
      </form>
    </dialog>
    <div className="study-actions writing-filters">
      {['', ...new Set(all.map(task => task.genre))].map(key =>
        <button key={key} aria-pressed={genre === key} onClick={() => { resetReturn(); filter(key) }}>{genres[key] ?? t('All', '全部')}</button>)}
      {(drafts || all.some(task => task.edited)) && <button aria-pressed={drafts} onClick={() => { resetReturn(); showDrafts(!drafts) }}>{t('Saved drafts', '已存草稿')}</button>}
      {!!students.length && <select aria-label={t('Demo classwork', '示範課堂作業')} value={student}
        onChange={e => { resetReturn(); setView(undefined); choose(e.target.value); filter(''); showDrafts(false) }}>
        <option value="">{t('Personal only', '只看個人練習')}</option>
        {students.map(s => <option key={s.token} value={s.token}>{t('Include demo work · ', '包括示範作業 · ') + s.name}</option>)}
      </select>}
    </div>
    {student && !view && <p role="status">{view === null ? t('Classwork unavailable.', '課堂作業暫時無法開啟。') : t('Opening classwork…', '正在開啟課堂作業…')}</p>}
    {!!view && !assigned.length && <p>{t('No writing assigned yet.', '暫未有寫作功課。')}</p>}
    {!results.length && <p role="status">{drafts
      ? t('No drafts in this category. Turn off Saved drafts to see all tasks.', '這個文類未有草稿。取消「已存草稿」即可查看全部題目。')
      : t('No tasks match this category. Choose All to see more.', '這個文類未有題目。請選「全部」查看其他題目。')}</p>}
    {group(assigned, t('Class assignments', '課堂作業'), false)}
    {group(personal, t('Personal practice', '個人練習'), true)}
  </>
}
