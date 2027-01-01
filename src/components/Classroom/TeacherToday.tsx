import { useEffect, useRef, useState } from 'react'
import { apiRequest, levelName, type Lang } from '../EvidenceReading/reading-api'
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
function useLive<T>(path: string, revision = 0) {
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
        .catch(() => { if (!signal.aborted) update({ path, value: null }) })
    }
    refresh()
    const timer = setInterval(refresh, 15_000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      controller?.abort()
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [path, revision])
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

function ReportPanel({ lang, onReport, t, room, visitId, close }: Props & {
  t: Translate; room: string; visitId: string; close: () => void
}) {
  const [period, setPeriod] = useState<Period>('week')
  const [revision, refresh] = useState(0)
  const [busy, setBusy] = useState(false)
  const [message, say] = useState('')
  const pending = useRef<{ payload: string; requestId: string }>()
  const data = useLive<Summary>(base(room) + '/summary?window=' + period, revision)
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
    <div className="teacher-actions">
      <label>{t('Report period', '報告期間')}
        <select disabled={busy} value={period} onChange={event => { setPeriod(event.target.value as Period); say('') }}>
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
      <ClassTrends lang={lang} data={data} />
      <div className="teacher-queues">
        <section className="teacher-follow">
          <h3>{t('Follow up', '需跟進')} · {data.followUps.length}</h3>
          {!data.followUps.length && <p>{t('No current observations.', '本期未有需跟進的觀察。')}</p>}
          {data.followUps.map(item => <Observation {...controls} item={item}
            key={[item.learnerId, item.skillId, item.evidenceRef, item.support.version].join('/')}
            pupil={data.learners.find(p => p.learnerId === item.learnerId)!} />)}
          {data.groups.map(group => <PublishGroup {...controls} group={group} today={data.coverage.end}
            key={group.skillId + group.members.join('/')} />)}
        </section>
        <div className="teacher-work">
          <section>
            <h3>{t('Awaiting submission', '待交')} · {data.pending.length}</h3>
            {data.pending.map(item => <article key={item.learnerId + item.assignmentId}>
              <p><strong>{item.learnerId}</strong> · {item.title}</p><p>{t('Due', '截止日期')} · {item.due}</p>
              {item.reminded ? <p>{t('Reminder in workspace', '已在工作區提醒')}</p>
                : <button disabled={busy} onClick={() => void save({ kind: 'remind', learnerId: item.learnerId,
                  assignmentId: item.assignmentId })}>{t('Remind in workspace', '在工作區提醒')}</button>}
            </article>)}
          </section>
          <section>
            <h3>{t('Awaiting feedback', '待批')} · {data.grading.length}</h3>
            {data.grading.map(item => <article key={item.evidenceRef}>
              <p>{item.learnerId} · {item.title} · v{item.version}</p>
              <button onClick={() => onReport(item.evidenceRef)}>{t('Review submitted reading', '查看已交作答')}</button>
            </article>)}
          </section>
          <section>
            <h3>{t('Check explanations', '待覆核')} · {data.review.length}</h3>
            {data.review.map(item => <article key={item.evidenceRef + item.seq}>
              <button onClick={() => onReport(item.evidenceRef)}>{t('Read explanation', '查看解釋')} · {item.learnerId}</button>
            </article>)}
          </section>
        </div>
      </div>
      <details>
        <summary>{t('Individual records', '個人記錄')} · {data.learners.length}</summary>
        {data.learners.map(pupil => <LearnerReport {...controls} key={pupil.learnerId} pupil={pupil} />)}
      </details>
      <details>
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

export function TeacherToday({ lang, onReport }: Props) {
  const t: Translate = (en, zh) => lang === 'en' ? en : zh
  const [selected, select] = useState('')
  const [visit, setVisit] = useState<{ room: string; visitId: string }>()
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState(false)
  const desk = useLive<{ classes: { id: string }[] }>('/api/pilot/assignments')
  const room = desk?.classes.find(c => c.id === selected)?.id ?? desk?.classes[0]?.id
  async function open() {
    if (!room || opening) return
    setOpening(true)
    setError(false)
    try {
      const result = await apiRequest<{ visitId: string }>(base(room) + '/visits', {})
      setVisit({ room, visitId: result.visitId })
    } catch { setError(true) }
    finally { setOpening(false) }
  }
  if (!room || !desk) return null
  return <section className="teacher-today pilot-paper">
    <div className="teacher-actions">
      <h2>{t('Today in class', '今日班務')}</h2>
      {desk.classes.length > 1 ? <label>{t('Report class', '報告班別')}
        <select disabled={opening || Boolean(visit && visit.room === room)} value={room} onChange={event => {
          select(event.target.value); setVisit(undefined)
        }}>{desk.classes.map(c => <option key={c.id}>{c.id}</option>)}</select>
      </label> : <strong>{room}</strong>}
      {visit?.room !== room && <button className="pilot-primary" disabled={opening} onClick={() => void open()}>
        {t('Open class report', '開啟班級報告')}</button>}
    </div>
    {error && <p role="alert">{t('Unable to open report. Check access.', '無法開啟報告，請檢查權限。')}</p>}
    {visit?.room === room && <ReportPanel {...visit} lang={lang} t={t} onReport={onReport} close={() => setVisit(undefined)} />}
  </section>
}
