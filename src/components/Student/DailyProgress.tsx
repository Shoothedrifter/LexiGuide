import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { personalRequest, progressChanged, useActivityTime } from '../../lib/activity-events'
import type { Lang } from '../EvidenceReading/reading-api'
import './daily-progress.css'

type Summary = {
  from: string; to: string; started: number; completed: number; completedEarlierStarts: number; activeSeconds: number | null
  cardsReviewed: number; coverage: { from: string | null; to: string | null }
  byKind: Record<string, { started: number; completed: number }>
  skills: Record<string, { num: number; den: number; hints: number }>
}
type Prompt = { word: string; meaning: string; en: string; zh: string; options: string[] }
type Activity = {
  activityId: string | null; version: number; step: number; complete: boolean
  items?: Prompt[]; draft?: string; correct?: boolean
}
type States = Record<string, Activity>
type Props = { learner: string; lang: Lang; active?: string; onEditing: (dirty: boolean) => void; choose: (kind?: string) => void }
const exercises = ['writing', 'cards', 'practice', 'srl']

export function DailyProgress({ learner, lang, active, choose, onEditing }: Props) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const labels: Record<string, string> = {
    writing: t('Short writing','短寫作'), cards: t('Word cards','生詞卡'), srl: t('Reflection','學習反思'),
    practice: t('Quick practice','短練習'), reading: t('Reading','閱讀'), classwork: t('Classwork','課業'),
    starting: t('Starting checks','起點練習'),
  }
  const [stats, setStats] = useState<Summary>()
  const [states, setStates] = useState<States>()
  const [details, setDetails] = useState(false)
  const [range, setRange] = useState('')
  const [draft, setDraft] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState(false)
  const [invalidRange, setInvalidRange] = useState(false)
  const pending = useRef<{ key: string; requestId: string }>()
  const heading = useRef<HTMLHeadingElement>(null)
  const state = active && states ? states[active] : undefined
  const item = state?.items?.[state.step]
  useActivityTime(learner, state && !state.complete ? state.activityId : null, '.daily-exercise')

  const editing = draft !== undefined && draft !== (states?.writing.draft ?? '')
  // The next keypress can activate a plan button before a passive effect is flushed.
  useLayoutEffect(() => { onEditing(editing || busy) }, [editing, busy, onEditing])
  useLayoutEffect(() => () => onEditing(false), [onEditing])
  const reload = useCallback(async (signal?: AbortSignal) => {
    try {
      const result = await personalRequest<{ activities: States }>(learner, 'activities', undefined, signal)
      if (!signal?.aborted) {
        if (!signal) pending.current = undefined
        setStates(previous => JSON.stringify(previous) === JSON.stringify(result.activities) ? previous : result.activities)
        setDraft(undefined)
        setProblem(false)
      }
    } catch (error) {
      if (!signal?.aborted && (error as Error).message === '404') setStates(undefined)
      else if (!signal?.aborted) setProblem(true)
    }
  }, [learner])
  useEffect(() => {
    if (busy || editing || pending.current) return
    const controller = new AbortController()
    const update = () => { if (!document.hidden) void reload(controller.signal) }
    update()
    const timer = window.setInterval(update, 15000)
    document.addEventListener('visibilitychange', update)
    return () => {
      controller.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [reload, busy, editing, active])
  useEffect(() => {
    let controller: AbortController | undefined
    const update = () => {
      if (document.hidden) return
      controller?.abort()
      const { signal } = controller = new AbortController()
      personalRequest<Summary>(learner, 'summary' + range, undefined, signal).then(result => {
        if (!signal.aborted) { setStats(result); setInvalidRange(false) }
      }).catch(error => {
        if (!signal.aborted) {
          setStats(undefined)
          setInvalidRange(error.message === '400')
          if (['401','403','404'].includes(error.message)) { setStates(undefined); setDraft(undefined) }
        }
      })
    }
    update()
    window.addEventListener('pilot-progress', update)
    document.addEventListener('visibilitychange', update)
    const timer = window.setInterval(update, 15000)
    return () => {
      controller?.abort()
      window.removeEventListener('pilot-progress', update)
      document.removeEventListener('visibilitychange', update)
      window.clearInterval(timer)
    }
  }, [learner, range])
  useEffect(() => { if (active && state) heading.current?.focus() }, [active, state])

  async function answer(action: string, value: string) {
    if (!state || !active || busy) return
    const body = { action, value, activityId: state.activityId, expectedVersion: state.version }
    const key = JSON.stringify([active, body])
    if (pending.current?.key !== key) pending.current = { key, requestId: crypto.randomUUID() }
    setBusy(true)
    try {
      const saved = await personalRequest<Activity>(learner, 'activities/' + active + '/responses',
        { ...body, requestId: pending.current.requestId })
      pending.current = undefined
      setStates(previous => ({ ...previous, [active]: saved }))
      setProblem(false)
      setDraft(undefined)
      progressChanged(true)
    } catch (error) {
      if (['401','403','404'].includes((error as Error).message)) { setStates(undefined); setDraft(undefined) }
      setProblem(true)
    } finally { setBusy(false) }
  }
  const writing = draft ?? state?.draft ?? ''
  return <section className="pilot-paper daily-progress">
    <header><h2>{details ? t('My progress','我的進度') : t('Today’s progress','今日進度')}</h2>
      <button aria-expanded={details} onClick={() => { setDetails(!details); setRange('') }}>
        {details ? t('Back to today','返回今天') : t('My progress','我的進度')}</button></header>
    {details && <form key={stats?.from + range} onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      setRange('?' + new URLSearchParams({ from: String(data.get('from')), to: String(data.get('to')) }))
    }}>
      <label>{t('From','由')}<input required type="date" name="from" defaultValue={stats?.from} /></label>
      <label>{t('To','至')}<input required type="date" name="to" defaultValue={stats?.to} /></label>
      <button>{t('Apply dates','套用日期')}</button>
    </form>}
    {invalidRange && <p role="alert">{t('Use up to 366 days, ending by today in Hong Kong.','請選擇截至香港今日、最多 366 天的日期範圍。')}</p>}
    {stats && <>
      <dl>
        <div><dt>{t('Completed / started','完成 / 開始')}</dt><dd>{stats.started ? stats.completed + ' / ' + stats.started : t('No activity','尚未開始')}</dd></div>
        <div><dt>{t('Cards reviewed','已溫習生詞卡')}</dt><dd>{stats.cardsReviewed}</dd></div>
        <div><dt>{t('Active time','活動時間')}</dt><dd>{stats.activeSeconds === null ? t('Unknown','未有記錄') : stats.activeSeconds + t(' sec',' 秒')}</dd></div>
      </dl>
      {stats.completedEarlierStarts > 0 && <p>{t('Earlier tasks finished in this period','本期完成的早前任務')} · {stats.completedEarlierStarts}</p>}
      {details && <div>
        <p>{t('Hong Kong dates · Observed activity','香港日期 · 有活動記錄')} · {stats.coverage.from ? stats.coverage.from + ' – ' + stats.coverage.to : t('No observations','未有記錄')}</p>
        {Object.entries(stats.byKind).map(([kind, count]) => <p key={kind}>{labels[kind]} · {count.completed} / {count.started}</p>)}
        <p>{t('Skills practised','練習技能')} · {Object.keys(stats.skills).length}</p>
        <p>{t('Tasks count on their start date. Time includes only recorded foreground intervals.',
          '任務按開始日期計算。時間只包括有記錄的前台活動。')}</p>
      </div>}
    </>}
    {states && <nav aria-label={t('Personal practice','個人練習')}>{exercises.map(kind =>
      <button key={kind} aria-pressed={active === kind} disabled={busy || (draft !== undefined && active !== kind)}
        onClick={() => { if (kind !== active) { choose(kind); setDraft(undefined) } }}>{labels[kind]}</button>)}</nav>}
    {state && active && <div className="daily-exercise">
      <h3 tabIndex={-1} ref={heading}>{labels[active]} {item && ' · ' + (state.step + 1) + ' / ' + state.items?.length}</h3>
      {state.correct !== undefined && <p role="status">{state.correct ? t('That meaning fits.','意思吻合。') :
        t('Look again at what happens in the sentence.','再看看句子中發生的事情。')}</p>}
      {active === 'cards' && !state.items?.length && <p>{t('No cards due today.','今天沒有到期的生詞卡。')}</p>}
      {state.complete ? <p role="status">{t('Completed today.','今天已完成。')}</p> : active === 'writing' ? <>
        <p>{t('Invite a classmate to a reading club. Include a time and place. Use fictional details.','邀請同學參加讀書會，寫明時間與地點。請使用虛構資料。')}</p>
        <label>{t('Your invitation','你的邀請')}<textarea rows={4} autoComplete="off" maxLength={1000}
          value={writing} disabled={busy} onChange={e => setDraft(e.target.value)} /></label>
        {state.draft && draft === undefined && <p role="status">{t('Draft saved.','已儲存草稿。')}</p>}
        <div><button disabled={busy || !writing.trim()} onClick={() => answer('save', writing)}>{t('Save draft','儲存草稿')}</button>
          <button className="pilot-primary" disabled={busy || writing.trim().length < 5} onClick={() => answer('submit', writing)}>{t('Submit writing','提交短寫作')}</button></div>
      </> : active === 'cards' && item ? <>
        <p><strong lang="en">{item.word}</strong> · <span lang="zh-Hant">{item.meaning}</span></p>
        <div><button disabled={busy} onClick={() => answer('review','again')}>{t('Review again','再溫習')}</button>
          <button disabled={busy} onClick={() => answer('review','known')}>{t('I know it','我記得')}</button></div>
      </> : item && <>
        <p lang="en">{item.en}</p>{lang === 'zh' && <p>{item.zh}</p>}
        <div>{item.options.map((option, i) => <button key={option} disabled={busy} onClick={() => answer('answer','abc'[i])}>{option}</button>)}</div>
      </>}
      <button disabled={busy} onClick={() => { choose(); setDraft(undefined) }}>
        {draft === undefined || writing.trim() === state.draft?.trim() ? t('Close activity','關閉練習') : t('Discard edits and close','放棄修改並關閉')}</button>
    </div>}
    {editing && <p role="status">{t('Save or discard your edits before opening another task.', '請先儲存或放棄修改，再開啟其他任務。')}</p>}
    {problem && <div role="alert">{t('Unable to sync. Retry or reload the saved version.','未能同步。請重試或載入已儲存的版本。')}
      <button disabled={busy} onClick={() => void reload()}>{t('Reload activity','重新載入練習')}</button></div>}
  </section>
}
