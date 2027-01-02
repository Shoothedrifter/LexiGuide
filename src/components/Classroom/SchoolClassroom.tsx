import { useCallback, useEffect, useRef, useState } from 'react'
import { apiRequest, ReadingError, levelName, type Lang, type Level } from '../EvidenceReading/reading-api'
import { fetchPracticePacks, type ReadingLesson } from '../../lib/reading-lessons'
import { useFamilyRelease } from './FamilyWeek'
import { PublicationReview } from './PublicationReview'
import './school-classroom.css'

const root = '/api/pilot/assignments'
type Group = { id: string; name: string; members: string[] }
type Class = { id: string; members: string[]; groups: Group[] }
type Revision = {
  version: number; reflection: string; shared: boolean; shareRevision?: number; shareAudience?: string; feedback: string | null
  evidence: { number: number; question: string; sentence: string; reason: string; hints: number }[]
}
type Recipient = {
  learnerId: string; version: number; versions: Revision[]; status?: 'pending' | 'in-progress' | 'submitted' | 'returned'
  attemptId?: string; complete?: boolean; readingVersion?: number
}
type Work = {
  id: string; classId: string; title: string; pack: string; material?: string; rubric: string
  due: string; overdue: boolean; supportLimit?: Level; recipients: Recipient[]
}
type Desk = { userId: string; classes: Class[]; assignments: Work[] }
type Item = { attemptId: string; pack: string }
type LearnerAccess = { id: string; availablePacks: string[] }
export type ReflectionDraft = { text: string; version: number }
type Props = { reflections: Map<string, ReflectionDraft>; lang: Lang; userId?: string; learners: LearnerAccess[]; role: 'teacher' | 'student' | 'guardian'; onRead: (item: Item) => void }
type Controls = {
  t: (en: string, zh: string) => string; busy: boolean
  save: (route: string, data: object, done?: () => void) => Promise<void>
}

function Groups({ room, t, busy, save }: Controls & { room: Class }) {
  const [editing, edit] = useState('')
  const group = room.groups.find(g => g.id === editing)
  const [members, setMembers] = useState<string[]>([])
  return <details>
    <summary>{t('Manage groups', '管理小組')}</summary>
    <label>{t('Choose a group', '選擇小組')}
      <select value={editing} onChange={event => {
        edit(event.target.value)
        setMembers(room.groups.find(g => g.id === event.target.value)?.members ?? [])
      }}>
        <option value="">{t('New group', '新增小組')}</option>
        {room.groups.map(g => <option key={g.id} value={g.id}>{g.name}</option>)}
      </select>
    </label>
    <form key={editing} onSubmit={event => {
      event.preventDefault()
      const form = event.currentTarget
      const name = new FormData(form).get('name')
      void save('/groups', { classId: room.id, name, members, id: group?.id }, () => {
        form.reset()
        edit('')
        setMembers([])
      })
    }}>
      <label>{t('Group name', '小組名稱')}<input name="name" required maxLength={60} defaultValue={group?.name} /></label>
      <fieldset>
        <legend>{t('Group members', '組員')}</legend>
        {room.members.map(id => <label key={id} className="school-member">
          <input type="checkbox" checked={members.includes(id)} onChange={event =>
            setMembers(event.target.checked ? [...members, id] : members.filter(m => m !== id))} />{id}
        </label>)}
      </fieldset>
      <p>{t('Changes only affect future assignments.', '變更只適用於日後發佈的作業。')}</p>
      <button disabled={busy || !members.length}>{t('Save group', '儲存小組')}</button>
    </form>
  </details>
}

function canUsePack(learners: LearnerAccess[], id: string, version: string) {
  return learners.some(learner => learner.id === id && learner.availablePacks.includes(version))
}

function Publish({ classes, learners, lang, ...controls }: Controls & {
  classes: Class[]; learners: LearnerAccess[]; lang: Lang
}) {
  const { t, busy, save } = controls
  const [classId, choose] = useState('')
  const [version, select] = useState('')
  const [audience, assign] = useState('class')
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [limit, setLimit] = useState<Level>(4)
  function resetAssignment() {
    select('')
    assign('class')
    setTitle('')
    setDue('')
    setLimit(4)
  }
  const [books, setBooks] = useState<ReadingLesson[]>()
  const [reload, retry] = useState(0)
  const room = classes.find(c => c.id === classId) ?? classes[0]
  const [target, targetId] = audience.split(':')
  const selectedGroup = room.groups.find(group => group.id === targetId)
  const recipients = target === 'class' ? room.members
    : target === 'group' ? selectedGroup?.members ?? []
    : room.members.filter(id => id === targetId)
  const eligible = books?.filter(book => recipients.length > 0 &&
    recipients.every(id => canUsePack(learners, id, book.pack)))
  const book = version ? eligible?.find(b => b.pack === version) : eligible?.[0]
  const [reviewing, review] = useState('')
  const scope = JSON.stringify([room.id, audience, recipients, book?.pack])
  const recipientLabel = target === 'class' ? t('Whole class', '全班') : target === 'group' ? selectedGroup?.name : targetId
  const panel = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const controller = new AbortController()
    fetchPracticePacks(controller.signal).then(list => { if (!controller.signal.aborted) setBooks(list) })
      .catch(() => { if (!controller.signal.aborted) setBooks([]) })
    return () => controller.abort()
  }, [reload])
  return <details className="school-publish reading-publish" ref={panel}>
    <summary>{t('Set reading work', '布置閱讀作業')}</summary>
    <div className="school-fields">
      <label>{t('Class', '班別')}
        <select value={room.id} onChange={event => { choose(event.target.value); resetAssignment() }}>
          {classes.map(c => <option key={c.id}>{c.id}</option>)}
        </select>
      </label>
      {room.members.length > 0 && <Groups {...controls} key={room.id} room={room} />}
    </div>
    {!room.members.length ? <p>{t('No learners with reading approval in this class.', '此班暫無已獲閱讀授權的學生。')}</p> : <>
      <form className="school-compose" key={room.id} onSubmit={event => {
        event.preventDefault()
        const form = event.currentTarget
        const data = new FormData(form)
        if (!book || data.get('target') !== audience || data.get('pack') !== book.pack) return
        if (reviewing !== scope || (event.nativeEvent as SubmitEvent).submitter?.getAttribute('name') !== 'confirmPublication') {
          review(scope)
          return
        }
        review('')
        void save('', { classId: room.id, target, targetId, pack: book.pack, title: data.get('title'),
          due: data.get('due'), rubric: data.get('rubric'), material: data.get('material'),
          supportLimit: Number(data.get('limit')) }, () => {
            form.reset()
            resetAssignment()
            if (panel.current) panel.current.open = false
          })
      }}>
        <section>
          <h3>{t('Reading task', '閱讀任務')}</h3>
          <label>{t('Assignment title', '作業名稱')}<input name="title" required maxLength={100} value={title} onChange={e => setTitle(e.target.value)} /></label>
          <label>{t('Reading pack', '閱讀題包')}
            <select required name="pack" value={book?.pack ?? ''} onChange={event => select(event.target.value)}>
              {!book && <option value="" disabled>{t('Choose a reading pack', '選擇閱讀題包')}</option>}
              {eligible?.map(b => <option key={b.pack} value={b.pack}>{b.title} · {b.pack}</option>)}
            </select>
          </label>
          {book && <details><summary>{t('Preview story', '預覽故事')}</summary>
            <strong>{t('Read-only teacher preview', '教師唯讀預覽')} · {book.pack}</strong>
            <p lang="en">{book.content}</p></details>}
          {books && !eligible?.length && <>
            <p role="status">{t('No reading pack is available to everyone selected.', '暫無所有接收人均可使用的閱讀題包。')}</p>
            <button type="button" onClick={() => retry(n => n + 1)}>
              {t('Reload reading packs', '重新載入閱讀題包')}</button>
          </>}
          <label>{t('Success criteria', '完成準則')}<textarea name="rubric" maxLength={500} required /></label>
          <label>{t('Reference text (optional)', '參考文字（選填）')}<textarea name="material" maxLength={4000} /></label>
          <p>{t('Only the selected reading pack is scored. Leave personal details out of reference text.',
            '只評核所選題包。參考文字請勿包含個人資料。')}</p>
        </section>
        <section>
          <h3>{t('Recipients and help', '對象與支援')}</h3>
          <label>{t('Assign to', '指派給')}
            <select name="target" value={audience} onChange={event => { assign(event.target.value); select('') }}>
              {!recipients.length && <option disabled value={audience}>{t('Choose recipients', '選擇接收人')}</option>}
              <option value="class">{t('Whole class', '全班')} · {room.members.length}</option>
              {room.groups.filter(g => g.members.length).map(g =>
                <option value={'group:' + g.id} key={g.id}>{t('Group', '小組')} · {g.name}</option>)}
              {room.members.map(id => <option key={id} value={'student:' + id}>{t('Student', '學生')} · {id}</option>)}
            </select>
          </label>
          <label>{t('Due date (Hong Kong)', '截止日期（香港）')}<input name="due" type="date" required value={due} onChange={e => setDue(e.target.value)} /></label>
          <label>{t('Maximum help', '最高支援程度')}
            <select name="limit" value={limit} onChange={e => setLimit(Number(e.target.value) as Level)}>
              {([1, 2, 3, 4] as const).map(n => <option key={n} value={n}>{n} · {levelName[n][lang]}</option>)}
            </select>
          </label>
          <section className="school-check" aria-label={t('Check before publishing', '發佈前核對')}>
            <strong>{t('Check before publishing', '發佈前核對')}</strong>
            <p>{title || book?.title} · {book?.pack}</p>
            <p>{room.id} · {recipientLabel} · {recipients.length} {t('selected', '人')}</p>
            <p>{due || t('Choose a date', '請選擇日期')} · {limit} · {levelName[limit][lang]}</p>
          </section>
          <button className="pilot-primary" disabled={busy || !book}>{t('Publish assignment', '發佈作業')}</button>
          {book && reviewing === scope && <PublicationReview t={t} primary="pilot-primary" cancel={() => review('')}>
            <p>{title} · {book.title} · {book.pack}</p>
            <p>{room.id} · {recipientLabel} · {recipients.length} {t('selected', '人')}</p>
            <p>{due} · {limit} · {levelName[limit][lang]}</p>
          </PublicationReview>}
        </section>
      </form>
    </>}
  </details>
}

function StudentWork({ row, work, onRead, t, busy, save, reflections }: Controls & {
  row: Recipient; work: Work; onRead: Props['onRead']; reflections: Props['reflections']
}) {
  // A new attempt starts fresh. A newer submission of the same attempt still needs conflict review.
  const key = JSON.stringify([row.learnerId, work.id, row.attemptId])
  const [draft, changeDraft] = useState(() => reflections.get(key))
  function setDraft(next?: ReflectionDraft) {
    if (next) reflections.set(key, next)
    else reflections.delete(key)
    changeDraft(next)
  }
  const reflection = draft?.text ?? row.versions[0]?.reflection ?? ''
  const conflict = draft && draft.version !== row.version
  const base = '/' + work.id
  const open = (revision: boolean) => save(base + '/start', revision ? { expectedVersion: row.version } : {})
  return <div className="school-actions">
    {!row.complete ? <button className="pilot-primary" disabled={busy} onClick={() => void open(false)}>
      {row.attemptId ? t('Resume assigned reading', '繼續閱讀作業') : t('Open assigned reading', '開啟閱讀作業')}
    </button> : <>
      <label>{t('Reflection (optional)', '閱讀心得（選填）')}
        <textarea maxLength={1000} value={reflection} onChange={e => setDraft({
          text: e.target.value, version: draft?.version ?? row.version,
        })} />
      </label>
      {conflict && <p role="alert">{t('Another device submitted work. Review the new version before keeping your draft.',
        '另一部裝置已提交作業。請查看新版本，再決定是否保留草稿。')}</p>}
      <div className="school-fields">
        {conflict ? <button onClick={() => setDraft({ text: reflection, version: row.version })}>
          {t('Keep my draft', '保留我的草稿')}</button> :
        <button className="pilot-primary" disabled={busy} onClick={() => void save(base + '/submissions', {
          expectedVersion: row.version, attemptId: row.attemptId, readingVersion: row.readingVersion, reflection,
        }, () => setDraft(undefined))}>{row.version ? t('Submit revision', '提交修訂版') : t('Submit classwork', '提交作業')}</button>}
        {row.version > 0 && !conflict && <button disabled={busy} onClick={() => void open(true)}>
          {t('Redo reading in a new draft', '另開草稿再讀一次')}</button>}
        {conflict && <button onClick={() => setDraft(undefined)}>{t('Use submitted version', '使用已提交版本')}</button>}
      </div>
      {row.attemptId && !row.version && <button disabled={busy} onClick={() => onRead({ attemptId: row.attemptId!, pack: work.pack })}>
        {t('Review reading', '回看閱讀')}</button>}
    </>}
  </div>
}

function Version({ item, path, learnerId, teacher, available, t, busy, save }: Controls & {
  item: Revision; path: string; learnerId: string; teacher: boolean; available: boolean
}) {
  const target = { learnerId, version: item.version }
  const release = { ...target, shareRevision: item.shareRevision }
  return <details className="school-version">
    <summary>{t('Version ', '版本 ')}{item.version}</summary>
    {item.reflection && <p>{item.reflection}</p>}
    {item.feedback && <blockquote><strong>{t('Teacher feedback', '教師評語')}</strong><p>{item.feedback}</p></blockquote>}
    {item.evidence.length > 0 && <ol>{item.evidence.map(line => <li key={line.number} value={line.number}>
      <strong lang="en">{line.question}</strong>
      <p lang="en">{line.sentence}</p>
      <p>{line.reason || t('No explanation recorded.', '未有記錄解釋。')}</p>
    </li>)}</ol>}
    {teacher && <>
      {available && !item.feedback && <form onSubmit={event => {
        event.preventDefault()
        const feedback = new FormData(event.currentTarget).get('feedback')
        void save(path + '/return', { ...target, feedback })
      }}>
        <label>{t('Teacher feedback', '教師評語')}<textarea name="feedback" required maxLength={1000} /></label>
        <button disabled={busy}>{t('Return version ', '批回版本 ')}{item.version}</button>
      </form>}
      {item.shared ? <div className="pilot-row">
        <p>{t('Shared with family', '已與家長分享')}</p>
        <button disabled={busy} onClick={() => void save(path + '/unshare', release)}>
          {t('Withdraw version ' + item.version + ' from family', '撤回家長分享版本 ' + item.version)}</button>
      </div> : available && <form key={item.shareAudience} onSubmit={event => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const family = { example: Number(data.get('example')), words: data.has('words'), scene: data.get('scene') }
        void save(path + '/share', { ...release, shareAudience: item.shareAudience, family })
      }}>
        <p>{t('Share this version’s reflection and feedback already returned. Only the question you select will include the learner’s answer in classwork.',
          '分享此版本的閱讀心得及已批回的評語。家長只會在作業中看到所選例題的作答。')}</p>
        <label>{t('Question example', '例題')}
          <select name="example" defaultValue="0">
            <option value="0">{t('No example', '不分享例題')}</option>
            {item.evidence.map(line => <option key={line.number} value={line.number}>
              {t('Question', '第')} {line.number}{t('', ' 題')}
            </option>)}
          </select>
        </label>
        <label className="school-member"><input type="checkbox" name="words" />
          {t('Include the story word list', '附上故事詞語表')}</label>
        <label>{t('Home activity', '家庭活動')}
          <select name="scene" defaultValue="">
            <option value="">{t('No activity', '不附活動')}</option>
            <option value="journey">{t('Read a sign on the way home', '回家途中讀路牌')}</option>
            <option value="meal">{t('Tell a story over dinner', '晚餐時說故事')}</option>
            <option value="shopping">{t('Compare labels at the shop', '購物時比較標籤')}</option>
          </select>
        </label>
        <button disabled={busy}>
          {t('Share version ' + item.version + ' with family', '與家長分享版本 ' + item.version)}</button>
      </form>}
    </>}
  </details>
}

export function SchoolClassroom({ lang, role, userId, learners, onRead, reflections }: Props) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const [ownDesk, setDesk] = useState<Desk>()
  const guardian = role === 'guardian'
  const { data: familyDesk, error: familyError, retry } = useFamilyRelease<Desk>(guardian ? root : undefined)
  const desk = guardian ? (!userId || familyDesk?.userId === userId ? familyDesk : undefined) : ownDesk
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(0)
  const pending = useRef<{ payload: string; requestId: string }>()
  const generation = useRef(0)
  const refresh = useCallback(async () => {
    if (guardian) { retry(); return }
    const order = ++generation.current
    try {
      const result = await apiRequest<Desk>(root)
      if (order !== generation.current) return
      if (userId && result.userId !== userId) { setDesk(undefined); return }
      setDesk(result)
    } catch (cause) {
      if (order !== generation.current) return
      if (cause instanceof ReadingError && [401, 403, 404].includes(cause.status)) setDesk(undefined)
      setError(1)
    }
  }, [userId, guardian, retry])
  useEffect(() => {
    if (guardian) return
    const verify = () => { if (!document.hidden) void refresh() }
    void refresh()
    const timer = setInterval(verify, 15000)
    document.addEventListener('visibilitychange', verify)
    return () => {
      generation.current++
      clearInterval(timer)
      document.removeEventListener('visibilitychange', verify)
    }
  }, [refresh, guardian])
  async function save(route: string, data: object, done?: () => void) {
    if (busy) return
    setBusy(true)
    setError(0)
    try {
      if (route.endsWith('/submissions')) {
        const payload = route + JSON.stringify(data)
        if (pending.current?.payload !== payload) pending.current = { payload, requestId: crypto.randomUUID() }
        data = { ...data, requestId: pending.current.requestId }
      }
      const item = await apiRequest<Item>(root + route, data)
      pending.current = undefined
      if (route.endsWith('/start')) { onRead(item); return }
      done?.()
      await refresh()
    } catch (cause) {
      setError(cause instanceof ReadingError ? cause.status : 1)
      await refresh()
    } finally { setBusy(false) }
  }
  const controls = { t, busy, save }
  // A guardian can receive different versions for different children in the same class.
  const assignments = guardian ? desk?.assignments.map(work => ({
    ...work, recipients: work.recipients.filter(row => row.learnerId === learners[0]?.id),
  })).filter(work => work.recipients.length) : desk?.assignments
  const statuses = { pending: t('Due', '待交'), 'in-progress': t('In progress', '作答中'),
    submitted: t('Submitted', '已提交'), returned: t('Returned', '已批回') }
  return <section className="school-classroom" aria-busy={busy}>
    <div className="pilot-row">
      <h2>{role === 'guardian' ? t('Shared classwork', '已分享的作業') : t('Classwork', '班級作業')}</h2>
      <button disabled={busy} onClick={() => { setError(0); void refresh() }}>{t('Refresh classwork', '重新整理作業')}</button>
    </div>
    {(error !== 0 || !!familyError) && <p role="alert">{error === 409 ? t('This work changed. Check the latest version before retrying.',
      '作業已更新，請查看最新版本再試。') : t('Could not update classwork. Check access and try again.', '未能更新作業，請檢查權限再試。')}</p>}
    {desk && role === 'teacher' && desk.classes.length > 0 && <Publish classes={desk.classes} learners={learners} lang={lang} {...controls} />}
    {assignments && !assignments.length && <p>{role === 'guardian' ?
      t('No classwork shared yet.', '暫時未有分享的作業。') : t('No assignments yet.', '暫時未有作業。')}</p>}
    {assignments?.map(work => <article key={work.id} className="pilot-paper school-work">
      <header>
        <p className="lesson-kicker">{work.classId} · {work.pack}</p>
        <h3>{work.title}</h3>
        <p>{t('Due (Hong Kong)', '截止日期（香港）')} · <time dateTime={work.due}>{work.due}</time>
          {work.overdue && <> · {t('Past due date', '已過截止日期')}</>}</p>
      </header>
      <div><strong>{t('Success criteria', '完成準則')}</strong><p>{work.rubric}</p></div>
      {work.material && <div><strong>{t('Reference only', '只供參考')}</strong><p>{work.material}</p></div>}
      {work.supportLimit && <p>{t('Maximum help', '最高支援程度')} · {levelName[work.supportLimit][lang]}</p>}
      {work.recipients.map(row => {
        const available = canUsePack(learners, row.learnerId, work.pack)
        return <section key={row.learnerId} className="school-recipient">
        <div className="pilot-row">
          {role !== 'student' && <strong>{row.learnerId}</strong>}
          {row.status && <strong className="school-status">{available ? statuses[row.status] : t('Read only', '只供回看')}</strong>}
        </div>
        {role === 'student' && row.versions[0]?.feedback && <p>{row.versions[0].feedback}</p>}
        {role === 'student' && available && <StudentWork key={row.attemptId} reflections={reflections} {...controls} row={row} work={work} onRead={onRead} />}
        {row.versions.map(item => <Version {...controls} key={item.version} item={item}
          teacher={role === 'teacher'} available={available} learnerId={row.learnerId} path={'/' + work.id} />)}
      </section>
      })}
    </article>)}
  </section>
}
