import { useEffect, useRef, useState } from 'react'
import { backTo, navigate } from '../../lib/student-navigation'
import { RoleLayout, NavIcon, TeamSignOut, type IconName } from '../Layout/RoleLayout'
import { ReadingCompanion } from '../Student/HomeFeature'
import './family-week.css'
import './demo-classroom.css'
import { PageLink } from '../Student/StudentNav'
import { TeacherReport } from '../EvidenceReading/TeacherReport'
import { shortEmail, type WritingSubmission } from '../../lib/writing-tasks'
import { cityLesson, readingLessons } from '../../lib/reading-lessons'
import { StudentReading } from '../EvidenceReading/StudentReading'
import { WritingStudio, resumeWriting } from '../Writing/WritingStudio'
import { FamilySchool } from './FamilySchool'
import { LanguageSwitch } from '../Student/LanguageSwitch'
import { useClassroomCopy } from './classroom-copy'
import { ClassLibrary, ReferenceMaterial } from './ClassLibrary'
import { PublishWork } from './PublishWork'
import { demoRequest, type Seat, type View, type Work, type TurnIn } from './demo-api'
import '../EvidenceReading/evidence.css'

function DemoLobby() {
  const { t, roleName, errorMessage } = useClassroomCopy()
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
    <header className="portal-actions demo-bar"><PageLink href="#student-home">{t('Back to Home', '返回首頁')}</PageLink><LanguageSwitch /><TeamSignOut /></header>
    <h1>{t('Demo classroom', '示範課室')}</h1>
    <p>{t('Practise with fictional learners Robin and Kit. Each role link opens only that role’s view. Use fictional work in this classroom.',
      '與虛構學生 Robin 和 Kit 一起練習。每個連結只開啟該角色的頁面。請只使用虛構作業。')}</p>
    {error && <p role="alert">{errorMessage(error)}</p>}
    {seats.map(s => <p key={s.token}><PageLink href={'#demo/' + s.token}>{roleName(s.role)} · {s.name}</PageLink></p>)}
    <button disabled={busy} className="student-primary" onClick={() => void create()}>{seats.length ? t('Create another demo classroom', '另建示範課室') : t('Create demo classroom', '建立示範課室')}</button>
  </div></main>
}

interface WorkProps { classroomId?: string; work: Work; row: TurnIn; base: string; recordKey: string; step?: string; act: (data: object) => Promise<void> }
function StudentWork({ classroomId, work, row, base, recordKey, step, act }: WorkProps) {
  const { t, lang, errorMessage } = useClassroomCopy()
  const back = base + '/work/' + work.id
  const [text, setText] = useState(() => sessionStorage.getItem(recordKey + '.answer') ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = (message: WritingSubmission) => act({ action: 'submit', work: work.id, ...message, expectedVersion: row.version })
  const email = work.writingTask === shortEmail.writingTask
  if (step && work.kind === 'writing') return <WritingStudio title={work.title} prompt={work.prompt} rubric={work.rubric}
    writingTask={work.writingTask} audience={email ? shortEmail.audience : 'My demo class'} latest={row.latest}
    recordKey={recordKey} step={step} back={back} base={back} submit={submit} />
  // Only legacy classroom records without a pack predate the City/Seed choice.
  const pack = work.pack ?? cityLesson.pack
  const lesson = readingLessons.find(item => item.pack === pack)
  if (step === 'read' && row.attempt) {
    if (!lesson) return <section><p role="alert">{t('This reading version is unavailable.', '此閱讀版本暫時無法使用。')}</p><PageLink href={back}>{t('Back to classwork', '返回作業')}</PageLink></section>
    const learnerKey = (classroomId ?? work.id) + '.' + Object.keys(work.pupils)[0]
    return <StudentReading key={row.attempt} lesson={lesson} lang={lang} assignment={{ attempt: row.attempt, back, learnerKey }} />
  }
  return <section className="portal-card classroom-form">
    <PageLink href={base}>{t('My classwork', '我的作業')}</PageLink>
    <h2>{work.title}</h2>
    {row.attempt && lesson && <p>{t('Reading pack', '閱讀題包')} · <span lang="en">{lesson.title} · {lesson.pack}</span></p>}
    <p>{work.prompt}</p><p>{t('Due', '截止日期')} · {work.due}</p><p>{work.rubric}</p>
    {work.material && <ReferenceMaterial item={work.material} />}
    {row.latest && <p>{t('Submitted version', '已提交版本')} {row.version}</p>}
    {row.feedback && <p>{t('Teacher feedback', '教師評語')} · {row.feedback}</p>}
    {work.kind === 'writing' ? <PageLink href={back + '/' + resumeWriting(recordKey)}>{t('Open assignment draft', '開啟作業草稿')}</PageLink> :
      <>{row.attempt ? <PageLink href={back + '/read'}>{t('Open assigned reading', '開啟指定閱讀')}</PageLink> :
        <label>{t('My sentences', '我的句子')}<textarea value={text} maxLength={1000} onChange={e => {
          setText(e.target.value); sessionStorage.setItem(recordKey + '.answer', e.target.value)
        }} /></label>}
        <button disabled={busy || (!row.attempt && !text.trim())} onClick={async () => {
          setBusy(true)
          try { await submit({ text }); setError('') }
          catch (e) { setError(e instanceof Error ? e.message : 'Could not submit.') }
          finally { setBusy(false) }
        }}>{t('Submit assignment', '提交作業')}</button></>}
    {error && <p role="alert">{errorMessage(error)}</p>}
  </section>
}

function SubmittedText({ version }: { version: WritingSubmission }) {
  const { t } = useClassroomCopy()
  return <>{version.subject !== undefined && <p>{t('Subject', '主旨')} · <span lang="en">{version.subject}</span></p>}<p className="draft-text" lang="en">{version.text}</p></>
}

function TeacherWork({ work, row, pupil, base, act }: { work: Work; row: TurnIn; pupil: string; base: string; act: WorkProps['act'] }) {
  const { t, errorMessage } = useClassroomCopy()
  const key = base + '.' + work.id + '.' + pupil + '.' + row.version
  const [feedback, setFeedback] = useState(() => sessionStorage.getItem(key) ?? row.feedback)
  const [share, setShare] = useState(!!row.shared)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <article className="portal-card classroom-form"><h3>{work.title}</h3><p>{row.version ? t('Version ', '版本 ') + row.version : t('Assigned', '已布置')}</p>
    {row.report && <PageLink href={base + '/evidence/' + work.id + '/' + pupil}>{t('Open reading evidence', '查看閱讀證據')}</PageLink>}
    {!!row.history?.length && <details><summary>{t('Previous submissions', '過往提交的版本')}</summary>
      {row.history.map((v, i) => <div key={i}><h4>{t('Version', '版本')} {i + 1}</h4><SubmittedText version={v} /></div>)}</details>}
    {row.latest && <><SubmittedText version={row.latest} /><p>{t('Criteria', '準則')} · {work.rubric}</p>
      <label>{t('Teacher feedback', '教師評語')}<textarea maxLength={1000} value={feedback} onChange={e => {
        sessionStorage.setItem(key, e.target.value); setFeedback(e.target.value)
      }} /></label>
      <label><input type="checkbox" checked={share} onChange={e => setShare(e.target.checked)} /> {t('Share this version and feedback with the demo family', '向示範家長分享此版本和評語')}</label>
      {error && <p role="alert">{errorMessage(error)}</p>}
      <button disabled={busy || !feedback.trim()} onClick={async () => {
        setBusy(true)
        try { await act({ action: 'return', work: work.id, pupil, version: row.version, feedback, share }); sessionStorage.removeItem(key); setError('') }
        catch (e) { setError(e instanceof Error ? e.message : 'Could not return work.') }
        finally { setBusy(false) }
      }}>{t('Return feedback', '發還評語')}</button>
      {row.feedback && <p>{t('Returned', '已發還')} · {row.feedback}</p>}</>}
  </article>
}
function SupportNote({ pupil, initial, act }: { pupil: string; initial: string; act: WorkProps['act'] }) {
  const { t, errorMessage } = useClassroomCopy()
  const [note, setNote] = useState(initial)
  const [status, setStatus] = useState('')
  return <details><summary>{t('Teacher support note', '教師支援備忘')}</summary>
    <label>{t('Private classroom note', '課室私人備忘')} <textarea value={note} maxLength={1000} onChange={e => setNote(e.target.value)} /></label>
    <button disabled={!note.trim()} onClick={async () => {
      try { await act({ action: 'note', pupil, note }); setStatus('Note saved.') }
      catch (e) { setStatus(e instanceof Error ? e.message : 'Could not save the note.') }
    }}>{t('Save note', '儲存備忘')}</button><p role="status">{status === 'Note saved.' ? t(status, '已儲存備忘。') : status && errorMessage(status)}</p>
  </details>
}
function FamilyView({ view, section, base }: { view: View; section?: string; base: string }) {
  const { t, copy, activityName } = useClassroomCopy()
  const [filter, setFilter] = useState('all')
  const now = new Date()
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7).getTime()
  const visible = view.work.filter(w => {
    const entry = Object.values(w.pupils)[0]?.latest
    return entry && (section === 'past' ? filter === 'all' || w.kind === filter : entry.at >= start)
  })
  const shared = t(visible.length + ' shared ' + (visible.length === 1 ? 'assignment' : 'assignments'), '已分享 ' + visible.length + ' 份作業')
  return <div className="demo-family">
    {!section && <header className="family-intro">
      <div><p>{view.name} · {t('This week', '本週')}</p>
        <h1>{shared}</h1>
        <p>{visible.length ? t('Ask which part your child would like to show you first.', '問問孩子最想先跟你分享哪一部分。') : copy('emptyFamily')}</p>
      </div>
      <ReadingCompanion compact />
      <div className="family-jumps"><PageLink href={base + '/help'}>{t('Try at home', '在家試試')}</PageLink></div>
    </header>}
    {section === 'school' ? <FamilySchool recordKey={base + '.meeting'} /> : section === 'help' ? <section className="portal-card"><h2>{t('Reading together', '親子共讀')}</h2>
      <details><summary>{t('When a passage feels difficult', '遇到難讀的段落時')}</summary><p>{t('Read one sentence together. Ask which word helped your child understand it.', '一起讀一句，問問孩子哪個詞幫助理解句意。')}</p></details>
      <details><summary>{t('After writing', '完成寫作後')}</summary><p>{t('Ask which detail your child added and why.', '問問孩子加了甚麼細節，為甚麼。')}</p></details></section> :
      <section className="portal-card"><h2>{section === 'past' ? t('Past work', '過往作業') : t('This week', '本週')}</h2>
        {section === 'past' && <label>{t('Filter by activity', '按活動篩選')} <select value={filter} onChange={e => setFilter(e.target.value)}>
          {(['all', 'writing', 'reading', 'words', 'check'] as const).map(k => <option key={k} value={k}>{activityName(k)}</option>)}</select></label>}
        {section === 'past' && <p>{shared}</p>}
        {section === 'past' && !visible.length && <p>{copy(section === 'past' && filter !== 'all' ? 'emptyFilter' : 'emptyFamily')}</p>}
        {visible.map(w => { const row = Object.values(w.pupils)[0]; return <details key={w.id}>
          <summary>{w.title}</summary>{row.latest && <SubmittedText version={row.latest} />}<p>{row.feedback}</p></details> })}
      </section>}</div>
}

function DemoNavigation({ view, section, base }: { view: View; section?: string; base: string }) {
  const { t } = useClassroomCopy()
  const items: [string, IconName, string][] = view.role === 'parent' ? [
    ['', 'Home', t('This week', '本週')], ['past', 'Work', t('Past work', '過往作業')],
    ['help', 'Help', t('How to help', '如何協助')], ['school', 'School', t('School', '學校')],
  ] : view.role === 'teacher' ? [
    ['', 'Today', t('Today', '今天')], ['reports', 'Reports', t('Reports', '報告')],
    ['materials', 'Read', t('Materials', '參考材料')], ['rubrics', 'Write', t('Rubrics', '評分準則')],
    ['assign', 'Work', t('Set work', '布置作業')], ['helper', 'Help', t('Classroom helper', '課室助手')],
  ] : [['', 'Work', t('Classwork', '班級作業')]]
  const active = section === 'student' || section === 'evidence' || section === 'support' ? 'reports'
    : section === 'work' ? '' : section ?? ''
  return items.map(([path, icon, label]) => <PageLink key={icon} href={path ? base + '/' + path : base}
    aria-current={path === active ? 'page' : undefined} aria-label={label}>
    <NavIcon name={icon} /><span>{path === 'helper' ? t('Helper', '助手') : label}</span>
  </PageLink>)
}

function DemoToday({ view, base, reports }: { view: View; base: string; reports: boolean }) {
  const { t } = useClassroomCopy()
  const students = Object.entries(view.roster!)
  const rows = view.work.flatMap(work => Object.values(work.pupils))
  const pending = rows.filter(row => !row.version).length
  const grading = rows.filter(row => row.latest && !row.feedback).length
  return <div className="demo-today">
    <header>
      <p>{view.name} · {t('Demo classroom', '示範課室')}</p>
      <h1>{reports ? t('Class reports', '班級報告') : grading ? t('Work is ready for feedback.', '有作業等待評閱。')
        : pending ? t('Some assignments are still due.', '還有作業尚未提交。') : t('Today', '今天')}</h1>
    </header>
    <ul className="demo-counts">
      <li><strong>{students.length}</strong>{t('learners', '名學生')}</li>
      <li><strong>{pending}</strong>{t('awaiting submission', '待提交')}</li>
      <li><strong>{grading}</strong>{t('to mark', '待評閱')}</li>
      <li><strong>{rows.filter(row => row.feedback).length}</strong>{t('returned', '已發還')}</li>
    </ul>
    <div className="demo-columns">
      <section className="portal-card">
        <h2>{t('Learners', '學生')}</h2>
        {students.map(([id, name]) => <p key={id}><PageLink href={base + '/student/' + id}>{name}</PageLink>
          <span>{view.work.filter(w => w.pupils[id]?.version).length} {t('submitted', '已提交')} / {
            view.work.filter(w => w.pupils[id]).length} {t('assigned', '已布置')}</span></p>)}
      </section>
      <section className="portal-card">
        <h2>{t('Follow-up', '跟進')}</h2>
        <PageLink href={base + '/support'}>{t('Support cards', '支援卡')}</PageLink>
      </section>
    </div>
  </div>
}

function ClassroomView({ token, route }: { token: string; route: string }) {
  const { t, lang, roleName, errorMessage, copy } = useClassroomCopy()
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
  if (!view) content = <p role="status">{error ? errorMessage(error) : t('Opening classroom…', '正在開啟課室…')}</p>
  else if (view.role === 'parent') content = <FamilyView view={view} section={section} base={base} />
  else if (view.role === 'student') content = work && section === 'work' ? <StudentWork classroomId={view.classroomId} work={work} row={Object.values(work.pupils)[0]} step={step}
    recordKey={'lexiguide.demo.draft.' + token + '.' + work.id} base={base} act={act} key={work.id} /> :
    <section className="portal-card"><h2>{t('My classwork', '我的作業')}</h2>{view.work.length === 0 && <p>{t('No assignments yet.', '暫時未有作業。')}</p>}
      {view.work.map(w => <p key={w.id}><PageLink href={base + '/work/' + w.id}>{w.title}</PageLink> · {w.due}</p>)}</section>
  else if (section === 'support') content = <><PageLink href={base}>{t('Teacher Today', '教師今日概覽')}</PageLink><h2>{t('Support cards', '支援卡')}</h2>
    {Object.entries(view.roster!).map(([id, name]) => <article className="portal-card" key={id}><h3>{name}</h3>
      <SupportNote pupil={id} initial={view.notes?.[id] ?? ''} act={act} /><PageLink href={base + '/student/' + id}>{t('Open learner report', '查看學生報告')}</PageLink></article>)}</>
  else if (section === 'helper') content = <><PageLink href={base}>{t('Teacher Today', '教師今日概覽')}</PageLink><section className="portal-card"><h2>{t('Classroom helper', '課室助手')}</h2>
    <details><summary>{t('Which work still needs feedback?', '哪些作業尚待評閱？')}</summary>
      {view.work.flatMap(w => Object.entries(w.pupils).filter(([, r]) => r.latest && !r.feedback).map(([id]) =>
        <p key={w.id + id}><PageLink href={base + '/student/' + id}>{view.roster![id]} · {w.title}</PageLink></p>))}
      {!view.work.some(w => Object.values(w.pupils).some(r => r.latest && !r.feedback)) && <p>{t('All submitted work has been reviewed.', '所有已提交的作業均已評閱。')}</p>}</details>
    <details><summary>{t('Who has an outstanding assignment?', '誰還沒交作業？')}</summary>{view.work.flatMap(w =>
      Object.entries(w.pupils).filter(([, r]) => !r.version).map(([id]) => <p key={w.id + id}>{view.roster![id]} · {w.title} · {w.due}</p>))}
      {!view.work.some(w => Object.values(w.pupils).some(r => !r.version)) && <p>{t('No outstanding assignments.', '所有作業均已提交。')}</p>}</details></section></>
  else if (section === 'materials' || section === 'rubrics') content = <ClassLibrary key={section} kind={section} items={view[section] ?? []} id={target} base={base} act={act} />
  else if (section === 'assign') content = <PublishWork key={step ?? "new"} checkPreview={view.checkPreview} token={token} collection={target}
    source={target === 'materials' || target === 'rubrics' ? view[target]?.find(i => i.id === step) : undefined} roster={view.roster!} onPublish={async data => {
    await act(data); navigate(base)
  }} />
  else if (section === 'evidence' && work?.pupils[step]?.report) content = <><button onClick={() => backTo(base + '/student/' + step)}>{t('Back to learner', '返回學生頁面')}</button>
    <TeacherReport token={work.pupils[step].report!} lang={lang} /></>
  else if (section === 'student' && view.roster?.[target]) content = <><PageLink href={base + '/reports'}>{t('All learners', '所有學生')}</PageLink>
    <h2>{view.roster[target]}</h2><SupportNote key={target} pupil={target} initial={view.notes?.[target] ?? ''} act={act} />
    {!view.work.some(w => w.pupils[target]) && <p>{copy('emptyLearner')}</p>}
    {view.work.filter(w => w.pupils[target]).map(w => <TeacherWork key={w.id + target + w.pupils[target].version} work={w} row={w.pupils[target]} pupil={target} base={base} act={act} />)}</>
  else content = <DemoToday view={view} base={base} reports={section === 'reports'} />
  const nestedMain = (section === 'evidence' && work?.pupils[step]?.report) ||
    (section === 'work' && step && (work?.kind === 'writing' || (step === 'read' && work?.kind === 'reading')))
  const Body = nestedMain ? 'div' : 'main'
  return <RoleLayout label={t('Classroom navigation', '課室導覽')}
    identity={<>
      <PageLink href={base} className="demo-identity">{t('Demo classroom', '示範課室')}{view ? ' · ' + roleName(view.role) + ' · ' + view.name : ''}</PageLink>
      <PageLink href="#demo">{t('Demo roles', '示範角色')}</PageLink>
    </>}
    tools={<><LanguageSwitch /><button className="role-action" aria-label={t('Refresh classroom', '重新整理課室')}
      onClick={() => setReload(n => n + 1)}><NavIcon name="Refresh" /><span>{t('Refresh classroom', '重新整理課室')}</span></button></>}
    navigation={view && <DemoNavigation view={view} section={section} base={base} />}>
    <div className="student-home lesson-shell">
      <Body className="portal-content">{error && view && <p role="alert">{errorMessage(error)}</p>}{content}</Body>
    </div>
  </RoleLayout>
}
export function DemoClassroom({ route }: { route: string }) {
  const token = route.split('/')[1]
  return token ? <ClassroomView key={token} token={token} route={route} /> : <DemoLobby />
}
