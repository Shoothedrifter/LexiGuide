import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react'
import { apiRequest, levelName, ReadingError, type Lang } from '../EvidenceReading/reading-api'
import { ClassTrends, skillNames, type Period, type Skill, type Translate, type Trends } from './ClassTrends'
import { LearnerReport, Observation, type Controls, type FollowUp, type Pupil } from './LearnerReport'
import './teacher-today.css'

type Reminder = { assignmentId: string; title: string; due: string }
type Work = Reminder & { learnerId: string }
type Group = { skillId: Skill; members: string[]; packs: { pack: string; title: string }[] }
type Summary = Trends & {
  learners: Pupil[]; followUps: FollowUp[]; groups: Group[]; pending: (Work & { reminded: boolean })[]
  grading: (Work & { version: number; evidenceRef: string })[]
  review: { learnerId: string; evidenceRef: string; seq: number }[]
  timing: { teachers: number; decisions: number; elapsedMs: number[] }
}
type Props = { lang: Lang; onReport: (attemptId: string) => void }
const base = (id: string) => '/api/pilot/classes/' + encodeURIComponent(id)

// Keep sensitive data in memory only. Drop it on any failed recheck or change of scope.
function useLive<T>(path: string, revision = 0, onDenied?: () => void) {
  const [snapshot, update] = useState<{ path: string; value: T | null }>()
  useEffect(() => {
    let controller: AbortController | undefined
    function refresh() {
      controller?.abort()
      if (document.hidden) return
      controller = new AbortController()
      const { signal } = controller
      apiRequest<T>(path, undefined, signal)
        .then(value => { if (!signal.aborted) update({ path, value }) })
        .catch(error => {
          if (signal.aborted) return
          update({ path, value: null })
          if (error instanceof ReadingError && [401, 403, 404].includes(error.status)) onDenied?.()
        })
    }
    refresh()
    const timer = setInterval(refresh, 15_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      controller?.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [path, revision, onDenied])
  return snapshot?.path === path ? snapshot.value : undefined
}

export function TeacherReminders({ lang }: Pick<Props, 'lang'>) {
  const inbox = useLive<{ items: Reminder[] }>('/api/pilot/me/reminders')
  if (!inbox?.items.length) return null
  return <section className="teacher-reminders pilot-paper" aria-live="polite">
    <h2>{lang === 'en' ? 'Classwork reminders' : '作業提醒'}</h2>
    {inbox.items.map(item => <p key={item.assignmentId}><strong>{item.title}</strong>
      {' · '}{lang === 'en' ? 'Due' : '截止日期'} <time dateTime={item.due}>{item.due}</time></p>)}
  </section>
}

function PublishGroup({ group, period, t, lang, busy, save, today }: Omit<Controls, 'onReport'> & {
  group: Group; today: string
}) {
  const [pack, choose] = useState('')
  const selected = group.packs.find(book => book.pack === pack) ?? group.packs[0]
  return <details className="teacher-group">
    <summary>{t('Suggested group', '建議小組')} · {skillNames[group.skillId][lang]} ({group.members.length})</summary>
    <p>{t('These learners requested hints in at least two of their last three readings for this skill.',
      '這些學生最近三篇涉及這項技能的閱讀中，至少兩篇曾主動索取提示。')}</p>
    <p><strong>{group.members.join(' · ')}</strong></p>
    {!group.packs.length ? <p>{t('No approved pack is available to all members.', '未有全組均獲准使用的題包。')}</p>
      : <form onSubmit={event => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        void save({ kind: 'publish', window: period, skillId: group.skillId, members: group.members,
          title: data.get('title'), pack: data.get('pack'), due: data.get('due'), supportLimit: Number(data.get('limit')),
          rubric: data.get('rubric') })
      }}>
        <label>{t('Group task', '小組任務')}<input name="title" required maxLength={100} defaultValue={skillNames[group.skillId][lang]} /></label>
        <label>{t('Practice story', '練習文章')}
          <select name="pack" value={selected.pack} onChange={event => choose(event.target.value)}>
            {group.packs.map(book => <option key={book.pack} value={book.pack}>{book.title}</option>)}
          </select>
          <small>{selected.pack}</small>
        </label>
        <label>{t('Due in Hong Kong', '截止日期（香港時間）')}<input name="due" min={today} type="date" required /></label>
        <label>{t('Help limit', '最高支援')}<select name="limit" defaultValue={3}>{([1, 2, 3, 4] as const).map(n =>
          <option key={n} value={n}>{n} · {levelName[n][lang]}</option>)}</select></label>
        <label>{t('What to look for', '學習要求')}<textarea name="rubric" rows={3} required maxLength={500} /></label>
        <p>{t('Confirm to create this group and assign the story to the listed learners.',
          '確認後才會建立小組，並向以上學生發佈作業。')}</p>
        <button disabled={busy} className="pilot-primary">{t('Confirm and assign', '確認並發佈')}</button>
      </form>}
  </details>
}

function overviewTitle(data: Summary, names: string[], t: Translate) {
  if (!data.counts.learners) return t('No learners available for reporting.', '暫無可查看報告的學生。')
  if (names.length) {
    const more = names.length - 2
    return <>{t('Check in with ', '跟進')}<bdi>{names[0]}</bdi>
      {names[1] && <>{t(' and ', '、')}<bdi>{names[1]}</bdi></>}
      {more > 0 ? t(`, plus ${more} more.`, `等 ${names.length} 名學生。`) : t('.', '的閱讀情況。')}</>
  }
  if (data.grading.length) return t('Give feedback on submitted reading.', '查看已交的閱讀作業，給予回饋。')
  if (data.review.length) return t('Check the explanations flagged for review.', '覆核學生的閱讀解釋。')
  if (data.pending.length) return t('Check outstanding reading assignments.', '查看待交的閱讀作業。')
  return t('No reading tasks need your attention today.', '今天暫無待處理的閱讀事項。')
}

function Overview({ data, t, names }: { data: Summary; t: Translate; names: string[] }) {
  const metrics = [
    [data.counts.sample + ' / ' + data.counts.learners, t('chose evidence · 7 days', '近 7 天曾選句的學生')],
    [data.pending.length, t('awaiting submission', '份待交作業')],
    [data.grading.length, t('readings to mark', '份待批閱讀作業')],
    [names.length, t('learners to check in with', '名學生需跟進')],
  ]
  return <ul className="teacher-metrics" aria-label={t('Class overview', '班級概況')}>
    {metrics.map(([value, label]) => <li key={label}><strong>{value}</strong> {label}</li>)}
  </ul>
}

type FocusItem = Pick<FollowUp, 'learnerId' | 'skillId'>
type ClassProps = Props & { room: string; t: Translate }
function ClassPreview({ room, lang, t, opening, open, returning, canPrepare }: Omit<ClassProps, 'onReport'> & {
  opening: boolean; open: (focus?: FocusItem) => void; returning: boolean; canPrepare: boolean
}) {
  const [revision, refresh] = useState(0)
  const data = useLive<Summary>(base(room) + '/summary?window=week', revision)
  const names = [...new Set(data?.followUps.map(item => item.learnerId))]
  const date = data && new Date(data.coverage.end).toLocaleDateString(t('en-GB', 'zh-HK'),
    { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Hong_Kong' })
  return <>
    <header className="teacher-lead">
      <p>{data ? <time dateTime={data.coverage.end}>{date}</time> : t('Today in class', '今日班務')} · {room}</p>
      <h1>{data ? overviewTitle(data, names, t) : t('Class reading', '班級閱讀')}</h1>
      {data === undefined && <p role="status">{t('Loading class overview…', '正在載入班級概況…')}</p>}
      {data === null ? <>
        <p role="alert">{t('Class overview unavailable. Check your access.', '無法載入班級概況，請檢查權限。')}</p>
        <button onClick={() => refresh(n => n + 1)}>{t('Try again', '重試')}</button>
      </> : data && <div className="teacher-actions">
        <button className="teacher-open pilot-primary" disabled={opening} autoFocus={returning}
        onClick={() => open()}>
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M3 3v18h18M8 16v-5m5 5V5m5 11V8" />
        </svg>{t('Open class report', '開啟班級報告')}</button>
        {canPrepare && <button disabled={opening} onClick={() => {
          // Keep the recipient and draft out of the URL and browser history.
          location.hash = 'preview-messages'
          history.replaceState({ ...history.state, lessonPreparation: true }, '')
        }}>{t('Lesson preparation', '備課')}</button>}
      </div>}
    </header>
    {data && <>
      <Overview data={data} names={names} t={t} />
      <div className="teacher-queues teacher-preview">
        <section className="teacher-card">
          <h3>{t('Check in with', '需跟進的學生')}</h3>
          {!names.length && <p>{t('No current observations.', '本期未有需跟進的觀察。')}</p>}
          {data.followUps.slice(0, 3).map(({ learnerId, skillId }) =>
            <article className="teacher-preview-row" key={learnerId + '/' + skillId}>
              <div><strong>{learnerId}</strong><p>{skillNames[skillId][lang]}</p></div>
              <button disabled={opening} onClick={() => open({ learnerId, skillId })}
                aria-label={t('Open report', '開啟報告') + ' · ' + learnerId + ' · ' + skillNames[skillId][lang]}>
                {t('Open report', '開啟報告')}</button>
            </article>)}
          {data.followUps.length > 3 && <p>{t('More observations in the class report.', '開啟班級報告查看更多觀察。')}</p>}
        </section>
        <section className="teacher-card">
          <h3>{t('Reading in the last 7 days', '近 7 天的班級閱讀')}</h3>
          <ClassTrends lang={lang} data={data} />
          {data.review.length > 0 && <p className="teacher-flag">
            {t('Explanations to check', '待覆核解釋')} · {data.review.length}</p>}
        </section>
      </div>
    </>}
  </>
}

function QueueItems({ children, t }: { children: ReactElement[]; t: Translate }) {
  const [first, ...remaining] = children
  return <>{first}{remaining.length > 0 && <details>
    <summary>{t('More items', '其餘待辦')} · {remaining.length}</summary>
    {remaining}
  </details>}</>
}

type Visit = { room: string; visitId: string; period: Period }

function ReportPanel({ lang, onReport, t, room, visitId, period, setPeriod, close, focus, onDenied }: ClassProps & Visit & {
  setPeriod: (period: Period) => void; close: () => void; focus?: FocusItem; onDenied: () => void
}) {
  const [revision, refresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, say] = useState('')
  const pending = useRef<{ payload: string; requestId: string }>()
  const data = useLive<Summary>(base(room) + '/summary?window=' + period, revision, onDenied)
  const [target, setTarget] = useState(focus)
  // A learner shortcut opens the evidence once, even if later refreshes remount the observation.
  useEffect(() => { if (data !== undefined) setTarget(undefined) }, [data])
  const queues = {
    follow: { ref: useRef<HTMLElement>(null), title: t('Follow up', '需跟進'), count: data?.followUps.length },
    pending: { ref: useRef<HTMLElement>(null), title: t('Awaiting submission', '待交'), count: data?.pending.length },
    grading: { ref: useRef<HTMLElement>(null), title: t('Awaiting feedback', '待批'), count: data?.grading.length },
    review: { ref: useRef<HTMLElement>(null), title: t('Check explanations', '待覆核'), count: data?.review.length },
  }
  const active = Object.values(queues).filter(queue => queue.count)
  const labels: Record<string, string> = {
    remind: t('Reminder added.', '已加入提醒。'), publish: t('Group assignment published.', '已發佈小組作業。'),
    support: t('Support updated.', '已更新支援。'),
  }
  async function save(action: Parameters<Controls['save']>[0]) {
    if (busy) return
    setBusy(true)
    say('')
    const payload = JSON.stringify(action)
    if (pending.current?.payload !== payload) pending.current = { requestId: crypto.randomUUID(), payload }
    try {
      await apiRequest(base(room) + '/interventions', {
        ...action, requestId: pending.current.requestId, confirmed: true, visitId,
      })
      pending.current = undefined
      say(action.kind)
    } catch { say('error') }
    finally { refresh(n => n + 1); setBusy(false) }
  }
  const controls = { lang, t, onReport, busy, period, save }
  return <>
    <div className="teacher-actions teacher-toolbar">
      <h1>{t('Class report', '班級報告')} · {room}</h1>
      <label>{t('Report period', '報告期間')}
        <select autoFocus={!focus} disabled={busy} value={period} onChange={event => { setPeriod(event.target.value as Period); say('') }}>
          <option value="week">{t('Last 7 days', '最近 7 天')}</option>
          <option value="term">{t('This term', '本學期')}</option>
          <option value="year">{t('Last 12 months', '最近 12 個月')}</option>
        </select>
      </label>
      <button disabled={busy} onClick={() => refresh(n => n + 1)}>{t('Refresh report', '重新整理報告')}</button>
      <button disabled={busy} onClick={close}>{t('Close report', '關閉報告')}</button>
    </div>
    {(message === 'error' || data === null) && <p role="alert">{t('Could not update. Check current permissions and refresh.',
      '未能更新。請檢查目前的權限，然後重新整理。')}</p>}
    {labels[message] && <p role="status" className="teacher-notice">{labels[message]}</p>}
    {data === undefined && <p role="status">{t('Loading report…', '正在載入報告…')}</p>}
    {data && <>
      <section className="teacher-card teacher-activity">
        <h3>{t('Class activity', '班級閱讀概況')}</h3>
        <ClassTrends lang={lang} data={data} compact>
          {active.length > 0 && <div className="teacher-actions teacher-jumps" role="group"
            aria-label={t('Go to classwork', '前往班級待辦')}>
            {active.map(({ title, count, ref }) => <button key={title} onClick={() => {
              ref.current?.focus({ preventScroll: true })
              ref.current?.scrollIntoView({ block: 'start' })
            }}>
              {title} · {count} <span aria-hidden="true">↓</span>
            </button>)}
          </div>}
        </ClassTrends>
      </section>
      <div className="teacher-queues">
        <section className="teacher-follow teacher-card" ref={queues.follow.ref} tabIndex={-1}>
          <h3>{t('Follow up', '需跟進')} · {data.followUps.length}</h3>
          {!data.followUps.length && <p>{t('No current observations.', '本期未有需跟進的觀察。')}</p>}
          {data.followUps.map(item => <Observation {...controls} item={item}
            initialInspect={target?.learnerId === item.learnerId && target.skillId === item.skillId}
            key={[item.learnerId, item.skillId, item.evidenceRef, item.support.version].join('/')}
            pupil={data.learners.find(p => p.learnerId === item.learnerId)!} />)}
          {data.groups.map(group => <PublishGroup {...controls} group={group} today={data.coverage.end}
            key={group.skillId + group.members.join('/')} />)}
        </section>
        <div className="teacher-work">
          <section className="teacher-card" ref={queues.pending.ref} tabIndex={-1}>
            <h3>{queues.pending.title} · {data.pending.length}</h3>
            <QueueItems t={t}>{data.pending.map(item => <article key={item.learnerId + item.assignmentId}>
              <p><strong>{item.learnerId}</strong> · {item.title}</p><p>{t('Due', '截止日期')} · {item.due}</p>
              {item.reminded ? <p>{t('Reminder in workspace', '已在工作區提醒')}</p>
                : <button disabled={busy} onClick={() => void save({ kind: 'remind', learnerId: item.learnerId,
                  assignmentId: item.assignmentId })}>{t('Remind in workspace', '在工作區提醒')}</button>}
            </article>)}</QueueItems>
          </section>
          <section className="teacher-card" ref={queues.grading.ref} tabIndex={-1}>
            <h3>{queues.grading.title} · {data.grading.length}</h3>
            <QueueItems t={t}>{data.grading.map(item => <article key={item.evidenceRef}>
              <p>{item.learnerId} · {item.title} · v{item.version}</p>
              <button onClick={() => onReport(item.evidenceRef)}>{t('Review submitted reading', '查看已交作答')}</button>
            </article>)}</QueueItems>
          </section>
          <section className="teacher-card" ref={queues.review.ref} tabIndex={-1}>
            <h3>{queues.review.title} · {data.review.length}</h3>
            <QueueItems t={t}>{data.review.map(item => <article key={item.evidenceRef + item.seq}>
              <button onClick={() => onReport(item.evidenceRef)}>{t('Read explanation', '查看解釋')} · {item.learnerId}</button>
            </article>)}</QueueItems>
          </section>
        </div>
      </div>
      <details className="teacher-card">
        <summary>{t('Individual records', '個人記錄')} · {data.learners.length}</summary>
        {data.learners.map(pupil => <LearnerReport {...controls} key={pupil.learnerId} pupil={pupil} />)}
      </details>
      <details className="teacher-card">
        <summary>{t('Time to first action', '選定首次教學行動所需時間')}</summary>
        <p>{t('Measured from opening a report to the first confirmed action. Goal under 30 seconds.',
          '由開啟報告計至首次確認教學行動，目標少於 30 秒。')}</p>
        <p>{t('Teachers', '教師人數')} · {data.timing.teachers}　{t('Decisions', '決定次數')} · {data.timing.decisions}</p>
        <p>{data.timing.decisions ? data.timing.elapsedMs.map(ms => ms / 1000 + t(' s', ' 秒')).join(' · ')
          : t('No valid sample', '無有效樣本')}</p>
      </details>
    </>}
  </>
}

export function TeacherToday({ lang, onReport, onVisitChange, canPrepare }: Props & {
  onVisitChange: (open: boolean) => void; canPrepare: boolean
}) {
  const t: Translate = (en, zh) => lang === 'en' ? en : zh
  const [selected, select] = useState('')
  const [revision, refresh] = useState(0)
  const [visit, setVisit] = useState<Visit | null>()
  useEffect(() => { onVisitChange(!!visit) }, [visit, onVisitChange])
  const [shortcut, setShortcut] = useState<FocusItem>()
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState(false)
  const request = useRef<AbortController>()
  const clearVisit = useCallback(() => {
    request.current?.abort()
    select('')
    setVisit(undefined)
    setShortcut(undefined)
    setOpening(false)
    setError(false)
  }, [])
  useEffect(() => () => request.current?.abort(), [])
  const desk = useLive<{ classes: { id: string }[] }>('/api/pilot/assignments', revision, clearVisit)
  const room = desk?.classes.find(c => c.id === selected)?.id ?? desk?.classes[0]?.id
  // Hide the report during a temporary roster failure. Only resume after the same class is authorized again.
  useEffect(() => {
    if (!desk) setShortcut(undefined)
    else if (selected && selected !== room) clearVisit()
  }, [desk, room, selected, clearVisit])

  async function open(focus?: FocusItem) {
    if (!room || opening || visit) return
    const controller = new AbortController()
    request.current = controller
    select(room)
    setOpening(true)
    setError(false)
    try {
      const result = await apiRequest<{ visitId: string }>(base(room) + '/visits', {}, controller.signal)
      if (controller.signal.aborted) return
      setShortcut(focus)
      setVisit({ room, visitId: result.visitId, period: 'week' })
    } catch { if (!controller.signal.aborted) setError(true) }
    finally { if (!controller.signal.aborted) setOpening(false) }
  }

  return <section className="teacher-today pilot-paper" aria-label={t('Today in class', '今日班務')}>
    {!desk || !room ? <>
      <h1>{t('Class reading', '班級閱讀')}</h1>
      {desk === undefined && <p role="status">{t('Loading classes…', '正在載入班別…')}</p>}
      {desk === null && <>
        <p role="alert">{t('Unable to load classes. Check your access.', '無法載入班別，請檢查權限。')}</p>
        <button onClick={() => refresh(n => n + 1)}>{t('Try again', '重試')}</button>
      </>}
      {desk && <p>{t('No classes assigned.', '暫未獲分配班別。')}</p>}
    </> : <>
      {desk.classes.length > 1 && <label className="teacher-room">{t('Report class', '報告班別')}
        <select disabled={opening || !!visit} value={room} onChange={event => {
          clearVisit()
          select(event.target.value)
        }}>{desk.classes.map(c => <option key={c.id}>{c.id}</option>)}</select>
      </label>}
      {error && <p role="alert">{t('Unable to open report. Check access.', '無法開啟報告，請檢查權限。')}</p>}
      {visit?.room === room ? <ReportPanel {...visit} lang={lang} t={t} onReport={onReport} focus={shortcut}
        setPeriod={period => setVisit({ ...visit, period })} onDenied={clearVisit}
        close={() => { setShortcut(undefined); setVisit(null) }} />
        : <ClassPreview key={room} room={room} lang={lang} t={t} opening={opening} open={open}
          canPrepare={canPrepare} returning={visit === null} />}
    </>}
  </section>
}
