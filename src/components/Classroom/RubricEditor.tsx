import { useEffect, useRef, useState, type FormEvent } from 'react'
import { apiRequest, ReadingError, type Lang } from '../EvidenceReading/reading-api'
import { useFamilyRelease } from './FamilyWeek'
import { PublicationReview } from './PublicationReview'
import './school-classroom.css'
import './rubric-writing.css'

const root = '/api/pilot/writing'
type Props = { lang: Lang; role: 'student' | 'teacher' | 'guardian'; userId: string }
type Translate = (en: string, zh: string) => string
type Dimension = { id: string; name: string; max: number; description: string }
type Task = { genre: string; title: string; audience: string; words: number; points: string[]; dimensions: Dimension[] }
type Draft = { step: number; plan: string[]; subject: string; first: string; final: string; checks: boolean[] }
type Feedback = { lines: { id: string; score: number; comment: string }[]; strength: string; nextStep: string }
type Version = {
  version: number; rubricVersion: number; task: Task; subject: string; final: string
  feedback: Feedback | null; shared?: boolean; shareRevision?: number; shareAudience?: string
}
type Work = {
  id: string; taskId: string; source: 'class' | 'personal'; learnerId: string; task: Task
  seq: number; version: number; rubricVersion: number; draftRubricVersion: number | null; draft: Draft | null; versions: Version[]
}
type Candidate = { task: Task; sample?: { subject: string; first: string; final: string; feedback: Feedback } }
type Desk = { userId: string; catalog: Candidate[]; classes: { id: string; count: number }[]; works: Work[] }
type Ack = { taskId?: string; version?: number; seq?: number }
type Controls = { t: Translate; busy: boolean; save: (url: string, data: object) => Promise<Ack | undefined> }
type Buffer = { draft: Draft; seq: number; version: number; rubric: number; dirty: boolean }

const genres: Record<string, [string, string]> = {
  email: ['Short email', '短電郵'], narrative: ['Narrative', '記敘文'], review: ['Short review', '短評'],
  letter: ['Letter', '書信'], diary: ['Diary', '日記'], speech: ['Speech', '演講辭'], report: ['Report', '報告'],
  argument: ['Argument', '議論文'], explanation: ['Explanation', '說明文'], blog: ['Blog post', '網誌'], proposal: ['Proposal', '建議書'],
}
const genreName = (id: string, t: Translate) => t(...genres[id])
const independent = { spellCheck: false, autoCorrect: 'off', autoComplete: 'off', autoCapitalize: 'off', lang: 'en' }
const confirmed = (event: FormEvent<HTMLFormElement>) =>
  (event.nativeEvent as SubmitEvent).submitter?.getAttribute('name') === 'confirmPublication'

function Criteria({ task, version, t }: { task: Task; version: number; t: Translate }) {
  return <section className="rubric-criteria">
    <h4>{t('Rubric', '評分準則')} v{version} · {genreName(task.genre, t)}</h4>
    <p>{t('Reader', '讀者')} · <span lang="en">{task.audience}</span> · {t('Aim for', '建議')} {task.words} {t('words', '詞')}</p>
    <ol lang="en">{task.points.map((p, i) => <li key={i}>{p}</li>)}</ol>
    <div className="rubric-grid">{task.dimensions.map(d => <div key={d.id} lang="en">
      <strong>{d.name} · {d.max}</strong><p>{d.description}</p>
    </div>)}</div>
  </section>
}

function Returned({ note, task, t }: { note: Feedback; task: Task; t: Translate }) {
  return <section className="rubric-return">
    {note.lines.map(line => {
      const d = task.dimensions.find(item => item.id === line.id)!
      return <p key={d.id}><strong lang="en">{d.name} · {line.score}/{d.max}</strong> {line.comment}</p>
    })}
    <h5>{t('One strength', '一項優點')}</h5><p>{note.strength}</p>
    <h5>{t('One next step', '下一步')}</h5><p>{note.nextStep}</p>
  </section>
}

function Dimensions({ items, t }: { items: Dimension[]; t: Translate }) {
  return <>{items.map((d, i) => <fieldset key={d.id}>
    <legend>{t('Criterion', '評分項目')} {i + 1}</legend>
    <div className="school-fields">
      <label>{t('Name', '名稱')} {i + 1}<input required name={'name' + i} defaultValue={d.name} maxLength={60} /></label>
      <label>{t('Maximum', '滿分')} {i + 1}<input required type="number" min={1} max={100} name={'max' + i} defaultValue={d.max || ''} /></label>
    </div>
    <label>{t('Description', '描述')} {i + 1}<textarea required maxLength={300} name={'description' + i} defaultValue={d.description} /></label>
  </fieldset>)}</>
}

function readDimensions(form: FormData, items: Dimension[]) {
  return items.map(({ id }, i) => ({ id, name: String(form.get('name' + i)), max: Number(form.get('max' + i)),
    description: String(form.get('description' + i)) }))
}

function TaskPicker({ desk, teacher, choose, t, busy, save }: Controls & {
  desk: Desk; teacher: boolean; choose: (id: string) => void
}) {
  const [index, select] = useState(0)
  const { task, sample } = desk.catalog[index]
  // Keep unsent teacher changes per genre, only while this authorized picker is mounted.
  const [drafts, setDrafts] = useState<Record<string, { classId: string; task: Task }>>({})
  const [reviewing, review] = useState<{ classId: string; task: Task; count: number }>()
  const draft = drafts[task.genre]
  const editable = draft?.task ?? task
  function readTask(editor: HTMLFormElement) {
    const form = new FormData(editor)
    return { classId: String(form.get('room')), task: {
      ...task, title: String(form.get('title')), audience: String(form.get('audience')), words: Number(form.get('words')),
      points: form.getAll('point').map(String), dimensions: readDimensions(form, task.dimensions),
    } }
  }
  const publish = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return
    if (!teacher) {
      const ack = await save(root + '/personal', { genre: task.genre })
      if (ack?.taskId) choose(ack.taskId)
      return
    }
    const data = readTask(event.currentTarget)
    const room = desk.classes.find(c => c.id === data.classId)
    if (!room) return
    const preview = { ...data, count: room.count }
    if (!confirmed(event) || JSON.stringify(preview) !== JSON.stringify(reviewing)) {
      review(preview)
      return
    }
    review(undefined)
    const ack = await save(root + '/publish', data)
    if (ack?.taskId) choose(ack.taskId)
  }
  const picker = <label>{teacher ? t('Genre', '文類') : t('Personal writing topic', '個人寫作題目')}
    <select value={index} disabled={busy} onChange={e => {
      if (teacher && e.target.form) setDrafts({ ...drafts, [task.genre]: readTask(e.target.form) })
      select(Number(e.target.value))
    }}>
      {desk.catalog.map(({ task: item }, i) => <option value={i} key={item.genre}>
        {genreName(item.genre, t)}{!teacher && ' · ' + item.title}
      </option>)}
    </select>
  </label>
  if (!teacher) return <form className="rubric-picker" onSubmit={publish}>
    {picker}
    <div aria-live="polite">
      <strong className="topic-title" lang="en">{task.title}</strong>
      <p>{t('Personal practice', '個人練習')} · {genreName(task.genre, t)} · {task.words} {t('words', '詞')}</p>
      <p>{t('Reader', '讀者')} · <span lang="en">{task.audience}</span></p>
    </div>
    <button className="pilot-primary" disabled={busy}>{t('Start personal writing', '開始個人寫作')}</button>
  </form>
  return <form className="rubric-layout" onSubmit={publish}>
    <section className="rubric-fields" aria-label={t('Rubric template', '評分準則範本')}>
      <h3>{t('Rubric template', '評分準則範本')}</h3>
      {picker}
      <p>{t('You can switch genres here. Drafts stay until you leave this page.',
        '切換文類時，草稿會保留至離開此頁。')}</p>
      <article className="rubric-original">
        <strong lang="en">{task.title}</strong>
        {task.dimensions.map(d => <div key={d.id} lang="en">
          <strong>{d.name} · 0–{d.max}</strong>
          <p>{d.description}</p>
        </div>)}
      </article>
      {sample && <details key={task.genre}><summary>{t('Synthetic sample and feedback', '合成示例與批改')}</summary>
        <p>{t('For the original prompt. Teaching review pending.', '示例依據原題，尚待教學審核。')}</p>
        <h4>{t('First draft', '初稿')}</h4><p lang="en">{sample.first}</p>
        <h4>{t('Revised draft', '修訂稿')}</h4><p lang="en">{sample.subject}</p><p lang="en">{sample.final}</p>
        <Returned note={sample.feedback} task={task} t={t} />
      </details>}
      <div className="rubric-fields" key={task.genre}>
        <h3>{t('Writing task', '寫作任務')}</h3>
        <label>{t('Task title', '寫作題目')}<input required name="title" maxLength={120} defaultValue={editable.title} /></label>
        <div className="school-fields">
          <label>{t('Reader', '讀者')}<input required name="audience" maxLength={160} defaultValue={editable.audience} /></label>
          <label>{t('Suggested words', '建議詞數')}<input required name="words" type="number" min={10} max={1000} defaultValue={editable.words || ''} /></label>
        </div>
        {editable.points.map((point, i) => <label key={i}>{t('Required point', '必寫重點')} {i + 1}
          <input required name="point" maxLength={240} defaultValue={point} /></label>)}
      </div>
    </section>
    <section className="rubric-fields" key={task.genre}>
      <h3>{t('Edit your copy', '編輯副本')}</h3>
      <Dimensions items={editable.dimensions} t={t} />
      <label>{t('Class', '班別')}<select required name="room" defaultValue={draft?.classId}>{desk.classes.map(c =>
        <option value={c.id} key={c.id}>{c.id} · {c.count} {t('eligible', '人可參與')}</option>)}</select></label>
      <button className="pilot-primary" disabled={busy || !desk.classes.length}>{t('Publish to class', '發佈至班別')}</button>
      {reviewing && <PublicationReview t={t} primary="pilot-primary" cancel={() => review(undefined)}>
        <p lang="en">{reviewing.task.title}</p>
        <p>{reviewing.classId} · {reviewing.count} {t('eligible', '人可參與')}</p>
        <p>{genreName(reviewing.task.genre, t)} · {reviewing.task.words} {t('words', '詞')}</p>
      </PublicationReview>}
    </section>
  </form>
}

function Mark({ v, work, t, busy, save }: Controls & { v: Version; work: Work }) {
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const lines = v.task.dimensions.map(({ id }, i) => ({
      id, score: Number(form.get('score' + i)), comment: form.get('comment' + i),
    }))
    void save('/api/pilot/submissions/' + work.id + '/feedback', {
      submissionVersion: v.version, rubricVersion: v.rubricVersion,
      lines, strength: form.get('strength'), nextStep: form.get('nextStep'),
    })
  }
  return <details><summary>{t('Give feedback', '批改作品')}</summary>
    <form onSubmit={submit}>
      {v.task.dimensions.map((d, i) => <fieldset key={d.id}>
        <legend lang="en">{d.name} · 0–{d.max}</legend><p lang="en">{d.description}</p>
        <label>{t('Score', '分數')} {i + 1}<input type="number" name={'score' + i} required min={0} max={d.max} /></label>
        <label>{t('Comment', '評語')} {i + 1}<textarea required maxLength={400} name={'comment' + i} /></label>
      </fieldset>)}
      <label>{t('One strength', '一項優點')}<textarea required maxLength={500} name="strength" /></label>
      <label>{t('One next step', '下一步')}<textarea required maxLength={500} name="nextStep" /></label>
      <button className="pilot-primary" disabled={busy}>{t('Return feedback', '發還評語')}</button>
    </form>
  </details>
}

function Versions({ work, role, ...controls }: Controls & { work: Work; role: Props['role'] }) {
  const { t, busy, save } = controls
  return <>{work.versions.map(v => <article className="rubric-version" key={v.version}>
    <h4>{role === 'guardian' ? t('Shared version', '分享版本') : t('Version', '版本')} {v.version} · {t('Rubric', '評分準則')} v{v.rubricVersion}</h4>
    {role === 'guardian' && <p lang="en">{v.task.title}</p>}
    {v.subject && <strong lang="en">{v.subject}</strong>}<p lang="en">{v.final}</p>
    <details><summary>{t('View original criteria', '查看提交時的準則')}</summary>
      <Criteria task={v.task} version={v.rubricVersion} t={t} /></details>
    {v.feedback && <Returned note={v.feedback} task={v.task} t={t} />}
    {role === 'teacher' && <>
      {!v.feedback && v.version === work.version && <Mark v={v} work={work} {...controls} />}
      {!v.shared && <p>{v.feedback ? t('Includes the final text and returned feedback.', '分享定稿和已發還的評語。')
        : t('Shares the final text only. Later feedback stays private.', '只分享定稿，之後的評語會保密。')}</p>}
      <button key={v.shareRevision + '/' + v.shareAudience} disabled={busy} onClick={() => void save(root + '/' + work.id + '/share', {
        submissionVersion: v.version, shareRevision: v.shareRevision, shared: !v.shared,
        ...(!v.shared && { shareAudience: v.shareAudience }),
      })}>{v.shared ? t(`Withdraw version ${v.version} from family`, `撤回家庭分享第 ${v.version} 版`)
        : t(`Share version ${v.version} with family`, `與家庭分享第 ${v.version} 版`)}</button>
    </>}
    {role === 'student' && v.shared && <p>{t('Shared with family', '已與家庭分享')}</p>}
  </article>)}</>
}

function Revise({ work, t, busy, save }: Controls & { work: Work }) {
  const [reviewing, review] = useState<Dimension[]>()
  return <details className="rubric-revise"><summary>{t('Revise rubric', '修訂評分準則')} · v{work.rubricVersion}</summary>
    <form onSubmit={event => {
      event.preventDefault()
      if (busy) return
      const dimensions = readDimensions(new FormData(event.currentTarget), work.task.dimensions)
      if (!confirmed(event) || JSON.stringify(dimensions) !== JSON.stringify(reviewing)) {
        review(dimensions)
        return
      }
      review(undefined)
      void save(root + '/' + work.id + '/rubric', {
        expectedVersion: work.rubricVersion, dimensions,
      })
    }}>
      <p>{t('Applies to future submissions for this whole class. Submitted versions keep their original rubric.',
        '全班下次交稿會採用新準則，已交版本保留原有準則。')}</p>
      <Dimensions items={work.task.dimensions} t={t} />
      <button disabled={busy}>{t('Publish revised rubric', '發佈修訂準則')}</button>
      {reviewing && <PublicationReview t={t} primary="pilot-primary" cancel={() => review(undefined)}
        title={t('Publish this revised rubric?', '確定發佈修訂後的評分準則？')}>
        <p lang="en">{work.task.title} · v{work.rubricVersion + 1}</p>
        <p>{t('This applies to future submissions for the whole class.', '全班下次交稿會採用這份準則。')}</p>
        {reviewing.map(d => <p key={d.id}><strong>{d.name} · {d.max}</strong> {d.description}</p>)}
      </PublicationReview>}
    </form>
  </details>
}

function bufferFor(work: Work): Buffer {
  return { draft: work.draft ?? { step: 1, plan: ['', '', '', ''], subject: '', first: '', final: '', checks: [false, false, false] },
    seq: work.seq, version: work.version, rubric: work.draftRubricVersion ?? work.rubricVersion, dirty: false }
}

function Steps({ work, local, update, t, busy, save }: Controls & {
  work: Work; local: Buffer; update: (value: Buffer) => void
}) {
  const [message, announce] = useState('')
  const title = useRef<HTMLHeadingElement>(null)
  const { draft } = local
  const { plan, step, first, final, checks } = draft
  const task = work.task
  const email = task.genre === 'email'
  const personal = work.source === 'personal'
  const labels = [t('Understand', '了解題目'), t('Plan', '計劃'), t('Write', '起草'), t('Improve', '修訂'), t('Feedback', '回饋')]
  const actions = [t('Start planning', '開始計劃'), t('Write a first draft', '撰寫初稿'), t('Improve my draft', '修訂初稿'),
    t('Review my work', '檢視作品'), personal ? t('Keep private version', '儲存私人版本') : t('Submit to teacher', '交給老師')]
  const questions = [t('Who will read this and why?', '為誰而寫？目的是甚麼？'), ...task.points]
  const revise = work.rubricVersion !== local.rubric
  const conflict = work.seq > local.seq
  const subject = <label>{t('Email subject', '電郵主題')}<input {...independent} required maxLength={160}
    value={draft.subject} onChange={e => edit({ subject: e.target.value })} /></label>

  function edit(change: Partial<Draft>) {
    announce('')
    update({ ...local, draft: { ...draft, ...change }, dirty: true })
  }

  async function persist(next: number, submit = false) {
    const copy = { ...draft, step: next }
    const result = await save(root + '/' + work.id + (submit ? '/submit' : '/draft'), {
      expectedSeq: local.seq, expectedVersion: local.version, rubricVersion: local.rubric, draft: copy,
    })
    if (result?.seq === undefined || result.version === undefined) return
    update({ ...local, draft: copy, seq: result.seq, version: result.version, dirty: false })
    announce(submit ? t('Version saved.', '已儲存版本。') : t('Draft saved.', '已儲存草稿。'))
    if (step !== next) requestAnimationFrame(() => title.current?.focus())
  }

  return <section className="rubric-steps">
    <h3 lang="en">{task.title}</h3>
    <p>{personal ? t('Only you can see this writing.', '只有你能查看這篇寫作。')
      : t('Your teacher sees the submitted text only. Your notes and first draft stay private.', '老師只會看到你交出的定稿。筆記及初稿只有你能查看。')}</p>
    {revise && <div role="alert">
      <p>{t('The rubric changed. Read the new criteria before continuing.', '評分準則已修訂。繼續前請先閱讀新準則。')}</p>
      <Criteria task={task} version={work.rubricVersion} t={t} />
      <button onClick={() => update({ ...local, rubric: work.rubricVersion })}>{t('Accept revised rubric', '確認新準則')}</button>
    </div>}
    {conflict && <section role="alert">
      <p>{t('A newer draft was saved on another device. Compare both before choosing a copy.', '另一部裝置已儲存較新的草稿，請先比較兩份草稿。')}</p>
      <details><summary>{t('Saved copy', '已儲存的版本')}</summary>
        <p>{work.draft?.plan.join(' · ')}</p><p>{work.draft?.subject}</p><p>{work.draft?.first}</p><p>{work.draft?.final}</p>
      </details>
      <button onClick={() => update(bufferFor(work))}>{t('Use saved copy', '使用已儲存版本')}</button>
      <button onClick={() => update({ ...local, seq: work.seq, version: work.version, dirty: true })}>{t('Keep my edits', '保留我的修訂')}</button>
    </section>}
    <ol className="rubric-progress">{labels.map((label, index) =>
      <li key={index} aria-current={index + 1 === step ? 'step' : undefined}>{index + 1} · {label}</li>)}</ol>
    <h4 ref={title} tabIndex={-1}>{step} / 5 · {labels[step - 1]}</h4>
    {step === 1 ? <Criteria task={task} version={work.rubricVersion} t={t} /> :
      <details><summary>{t('Check the criteria', '重溫準則')}</summary><Criteria task={task} version={work.rubricVersion} t={t} /></details>}
    <form onSubmit={event => {
      event.preventDefault()
      if (!busy && !revise && !conflict) void persist(Math.min(5, step + 1), step === 5)
    }}>
      <fieldset className="rubric-inputs" disabled={busy}>
        {step === 2 && plan.map((note, i) => <div key={i}><p>{questions[i]}</p>
          <label>{t('Plan', '筆記')} {i + 1}<input {...independent} required maxLength={400} value={note}
            onChange={e => edit({ plan: plan.map((p, j) => i === j ? e.target.value : p) })} /></label></div>)}
        {step === 3 && <>
          <ol lang="en">{plan.map((note, i) => <li key={i}>{note}</li>)}</ol>
          {email && subject}
          <label>{t('First draft', '初稿')}<textarea {...independent} rows={7} maxLength={6000} required
            value={first} onChange={e => edit({ first: e.target.value })} /></label>
        </>}
        {step === 4 && <>
          <p>{t('Find one place where your reader might need another detail.', '想想讀者在哪裏需要多一個細節。')}</p>
          <div className="school-fields">
            <div><strong>{t('First draft', '初稿')}</strong><p lang="en">{first}</p>
              <button type="button" disabled={!!final} onClick={() => edit({ final: first })}>{t('Copy my first draft', '複製我的初稿')}</button></div>
            <label>{t('Revised draft', '修訂稿')}<textarea {...independent} rows={8} required maxLength={6000}
              value={final} onChange={e => edit({ final: e.target.value, checks: [false, false, false] })} /></label>
          </div>
          <p>{final.trim() ? final.trim().split(/\s+/).length : 0} / {task.words} {t('suggested words', '建議詞數')}</p>
          <fieldset className="rubric-checks"><legend>{t('Self-check', '自我檢查')}</legend>
            {task.points.map((point, i) => <label key={i} className="school-member"><input type="checkbox" required
              checked={checks[i]} onChange={e => edit({ checks: checks.map((ch, j) => i === j ? e.target.checked : ch) })} />
              <span lang="en">{point}</span></label>)}
          </fieldset>
        </>}
        {step === 5 && <>
          {email && subject}
          <p lang="en">{final}</p>
          {!personal && local.version > 0 && <p>{t('Submit a changed draft to send your teacher a new version.',
            '修改草稿後再交，老師便會收到新版本。')}</p>}
          <p>{personal ? t('You can keep a version for yourself.', '你可儲存私人版本。')
            : t('Your teacher can return feedback and choose a version to share with your family.', '老師可發還評語，並選擇個別版本與家庭分享。')}</p>
        </>}
      </fieldset>
      <div className="rubric-actions">
        {step > 1 && <button type="button" disabled={busy} onClick={() => edit({ step: step - 1 })}>{t('Previous step', '上一步')}</button>}
        {step > 1 && <button type="button" disabled={busy || conflict || revise} onClick={() => void persist(step)}>{t('Save draft', '儲存草稿')}</button>}
        <button className="pilot-primary" disabled={busy || conflict || revise}>{actions[step - 1]}</button>
      </div>
    </form>
    <p role="status">{local.dirty ? t('Unsaved changes. Save before leaving.', '尚未儲存，離開前請先儲存。') : message}</p>
  </section>
}

export function RubricEditor({ lang, role, userId }: Props) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const { data, error, retry } = useFamilyRelease<Desk>(root)
  const desk = data?.userId === userId ? data : undefined
  const [selected, choose] = useState('')
  const [buffers, setBuffers] = useState<Record<string, Buffer>>({})
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState(0)
  const last = useRef<{ key: string; requestId: string }>()
  const teacher = role === 'teacher'
  const student = role === 'student'
  const current = desk?.works.find(w => w.taskId === selected) ?? desk?.works[0]
  const unsaved = Object.values(buffers).some(b => b.dirty)
  useEffect(() => {
    if (!unsaved) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])

  async function save(url: string, body: object) {
    if (busy) return
    setBusy(true)
    setFailure(0)
    const key = JSON.stringify([url, body])
    if (last.current?.key !== key) last.current = { key, requestId: crypto.randomUUID() }
    try {
      const ack = await apiRequest<Ack>(url, { ...body, requestId: last.current.requestId })
      last.current = undefined
      return ack
    } catch (e) {
      const status = e instanceof ReadingError ? e.status : 1
      setFailure(status)
      if (status === 401 || status === 404) retry()
    } finally {
      setBusy(false)
    }
  }

  const controls = { t, busy, save }
  return <section className={teacher ? 'school-classroom rubric-workshop teacher-rubrics' : 'pilot-paper school-classroom rubric-workshop'}>
    <h1>{t('Writing workshop', '寫作工作坊')}</h1>
    <p>{t('English · Synthetic preview · Teaching review pending', '英文科 · 合成預覽 · 尚待教學審核')}</p>
    {error || (data && !desk) ? <div role="alert">
      <p>{t('Writing is unavailable. Check your connection and access.', '暫時無法開啟寫作，請檢查連線及權限。')}</p>
      <button onClick={retry}>{t('Retry', '重試')}</button>
    </div> : !desk ? <p role="status">{t('Checking access…', '正在核對權限…')}</p> : <>
      {failure > 0 && <p role="alert">{failure === 409
        ? t('A version changed. Check the latest work before trying again.', '版本已更新，請先檢視最新內容。')
        : failure === 400 ? t('Check the required fields and score limits.', '請檢查必填欄位及分數上限。')
          : t('Could not save. Check your connection and try again.', '未能儲存，請檢查連線後重試。')}</p>}
      {teacher && <details className="school-publish">
        <summary>{t('Set a writing task', '布置寫作任務')}</summary>
        <TaskPicker {...controls} desk={desk} teacher choose={choose} />
      </details>}
      {student && <>
        <TaskPicker {...controls} desk={desk} teacher={false} choose={choose} />
        {current && <>
          <label>{t('Choose an assignment or personal draft', '選擇作業或個人草稿')}
            <select value={current.taskId} disabled={busy} onChange={e => choose(e.target.value)}>
              {desk.works.map((w, i) => <option key={w.id} value={w.taskId}>
                {w.source === 'class' ? t('Class', '課堂') : t('Personal', '個人')} · {w.task.title} · {desk.works.length - i}
                {buffers[w.id]?.dirty && ' *'}
              </option>)}
            </select>
          </label>
          <Steps key={current.id} {...controls} work={current} local={buffers[current.id] ?? bufferFor(current)}
            update={value => setBuffers(old => ({ ...old, [current.id]: value }))} />
          <Versions work={current} role={role} {...controls} />
        </>}
      </>}
      {!student && desk.works.map((work, index) => <section className="rubric-work" key={work.id}>
        <h3>{work.learnerId}{teacher && <> · <span lang="en">{work.task.title}</span></>}</h3>
        {teacher && <>
          {desk.works.findIndex(w => w.taskId === work.taskId) === index &&
            <Revise work={work} key={work.rubricVersion} {...controls} />}
          {!work.versions.length && <p>{t('Waiting for a submission.', '等待學生交稿。')}</p>}
        </>}
        <Versions work={work} role={role} {...controls} />
      </section>)}
      {!desk.works.length && <p>{teacher ? t('No writing tasks yet.', '暫無寫作任務。')
        : student ? t('Start a personal draft or wait for a class task.', '可開始個人寫作或等待老師發佈任務。')
          : t('No writing shared yet.', '暫無已分享的寫作。')}</p>}
    </>}
  </section>
}
