import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { clientHeaders } from '../../../shared/client-headers'
import type { Lang } from '../EvidenceReading/reading-api'
import { HomeFeature, PlanCheck } from './HomeFeature'
import { ReadingCoach, type CoachCard } from './ReadingCoach'
import './today-plan.css'

type Destination = { kind: string; activityId: string; pack?: string; assignmentId?: string }
type Props = { opening: boolean; lang: Lang; learner: string; onOpen: (item: Destination) => void }
type Item = Destination & {
  title?: string; grade?: string; due?: string; locked: boolean; minutes: number; fullMinutes: number
  skillId?: string; reasonCode: string; evidenceCount: number
  adjustments?: { easier?: string; harder?: string; topic?: string }
}
type Plan = {
  learnerId: string; version: number; date: string; budget: number; items: Item[]
  remainingRequired: number; sampleSize: number; canObserve: boolean
  readingCoach?: CoachCard[]
  suggestion: { grade: string; evidenceCount: number } | null
  habitEnabled: boolean; hasHabitRecord: boolean
  habit: { period: 'morning' | 'afternoon' | 'evening'; evidenceCount: number; days: number } | null
}
type Change = { action: string; activityId?: string; expectedVersion: number; date: string }
type Translate = (en: string, zh: string) => string

function reason(item: Item, t: Translate) {
  const n = item.evidenceCount
  switch (item.reasonCode) {
    case 'due': return t('Teacher assignment due ', '老師指定的作業，截止日期為 ') + item.due
    case 'assigned': return t('Assigned by your teacher. Due ', '老師指定的作業，截止日期為 ') + item.due
    case 'resume': return t('Pick up where you left off.', '從上次停下來的地方繼續。')
    case 'due-words': return t(`Words due for review · ${n}`, `有 ${n} 個詞語到期要溫習。`)
    case 'skill': {
      const skill = item.skillId === 'inference' ? t('making inferences', '推斷')
        : item.skillId === 'context-meaning' ? t('word meanings in context', '從上文下理找詞義')
          : t('finding evidence', '找證據')
      return t(`Based on your last ${n} readings at this level, try ${skill}.`,
        `根據最近 ${n} 篇同級閱讀，試試練習${skill}。`)
    }
    case 'choice': return t('This matches your choice for today.', '配合你今天的選擇。')
    case 'profile': return t('Chosen using your school year and interests.', '按你的年級和興趣選出。')
    case 'starter': return t('A starting text for Form 1.', '從這篇中一短文開始。')
    default: return t('A quick exercise that fits the time left.', '用餘下時間做一個短練習。')
  }
}

export function TodayPlan({ lang, learner, onOpen, opening }: Props) {
  const t: Translate = (en, zh) => lang === 'en' ? en : zh
  const [data, setData] = useState<Plan>()
  const [saving, setPending] = useState(false)
  const pending = saving || opening
  const [error, setError] = useState<'refresh' | 'unavailable'>()
  const request = useRef<{ controller: AbortController; saving: boolean }>()
  const prefix = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const featuredHeading = useRef<HTMLHeadingElement>(null)
  const focusAfterChange = useRef<'feature' | 'plan'>()
  const observations = useRef<HTMLElement>(null)
  const plan = data?.learnerId === learner ? data : undefined

  useLayoutEffect(() => {
    if (!plan || !focusAfterChange.current) return
    const target = focusAfterChange.current === 'feature' && featuredHeading.current ? featuredHeading.current : heading.current
    focusAfterChange.current = undefined
    target?.focus()
  }, [plan])

  const load = useCallback(async (change?: Change, featured = false) => {
    if (request.current) {
      if (!change || request.current.saving) return
      request.current.controller.abort()
    }
    const controller = new AbortController()
    request.current = { controller, saving: !!change }
    if (change) setPending(true)
    try {
      const fetchPlan = (body?: Change) => fetch('/api/me/plan' + (body ? '/choices' : ''), {
        method: body ? 'POST' : 'GET', headers: { ...clientHeaders(!!body), 'X-LexiGuide-Owner': learner },
        body: body && JSON.stringify(body), signal: controller.signal, cache: 'no-store',
      })
      let response = await fetchPlan(change)
      const stale = change && (response.status === 409 || response.status === 400)
      if (stale) response = await fetchPlan()
      if (!response.ok) throw new Error()
      const next: Plan = await response.json()
      if (next.learnerId !== learner) throw new Error()
      if (!controller.signal.aborted) {
        setData(next)
        setError(stale ? 'refresh' : undefined)
        if (change?.activityId) focusAfterChange.current = featured ? 'feature' : 'plan'
        if (change?.action === 'habit-delete') observations.current?.focus()
      }
    } catch {
      if (!controller.signal.aborted) {
        setData(undefined)
        setError('unavailable')
      }
    } finally {
      if (request.current?.controller === controller) {
        request.current = undefined
        setPending(false)
      }
    }
  }, [learner])

  useEffect(() => {
    const refresh = () => { if (!document.hidden) void load() }
    void load()
    const timer = window.setInterval(refresh, 15000)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('pilot-plan', refresh)
    return () => {
      request.current?.controller.abort()
      request.current = undefined
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('pilot-plan', refresh)
    }
  }, [load])

  const change = (action: string, item?: Item) => {
    if (plan) void load({ action, date: plan.date, expectedVersion: plan.version, activityId: item?.activityId }, item === plan.items[0])
  }
  const titles: Record<string, string> = {
    writing: t('Writing', '寫作'), practice: t('Short practice', '短練習'),
    srl: t('Learning reflection', '學習回顧'), cards: t('Word review', '詞語溫習'),
  }
  const minutes = (n: number) => t(`${n} min`, `${n} 分鐘`)
  const timing = (item: Item) => [item.grade, minutes(item.minutes)].filter(Boolean).join(' · ')
  const title = (item: Item) =>
    <span lang={item.kind === 'reading' ? 'en' : undefined}>{item.title ?? titles[item.kind]}</span>
  const split = (item: Item) => item.fullMinutes > item.minutes && <p className="today-split">
    {t(`This takes about ${minutes(item.fullMinutes)}. Do part now and continue later.`,
      `全項約需 ${minutes(item.fullMinutes)}。今天先做一部分，稍後再繼續。`)}</p>
  function adjustments(item: Item) {
    if (!plan || item.locked) return null
    return <>
      {plan.suggestion && item.kind === 'reading' && <p className="today-split">
        {t(`You chose every answer independently on the first try in two readings. Try ${plan.suggestion.grade}?`,
          `連續兩篇都能獨立首次選對全部答案。想試試 ${plan.suggestion.grade} 嗎？`)}</p>}
      <div className="today-actions">
        {item.adjustments?.easier && <button type="button" disabled={pending} onClick={() => change('easier', item)}>
          {t('Try easier', '試試較容易的')}</button>}
        {item.adjustments?.harder && <button type="button" disabled={pending} onClick={() => change('harder', item)}>
          {t('Try harder', '試試較難的')}</button>}
        {plan.suggestion && item.kind === 'reading' && <button type="button" disabled={pending} onClick={() => change('decline', item)}>
          {t('Keep this level', '保持這個程度')}</button>}
        {item.adjustments?.topic && <button type="button" disabled={pending} onClick={() => change('topic', item)}>
          {t('Change topic', '換個主題')}</button>}
        <button type="button" disabled={pending} onClick={() => change('ignore', item)}>
          {t('Skip today', '今天跳過')}</button>
      </div>
    </>
  }
  const first = plan?.items[0]
  const openLabel = t('Open step', '開啟任務')
  return <section className="today-plan home-dashboard" aria-busy={pending}>
    {error && <p role="alert">{error === 'refresh'
      ? t('The plan changed. Review the latest steps and choose again.', '計劃已有更新。請查看最新步驟並重新選擇。')
      : t('Plan unavailable. Check access and refresh.', '未能顯示計劃。請核對權限並更新。')}</p>}
    {!plan && !error && <p role="status">{t('Checking today’s tasks…', '正在核對今天的任務…')}</p>}
    {first && <HomeFeature headingRef={featuredHeading}
      eyebrow={first.assignmentId ? t('Teacher assignment', '老師指定的作業')
        : first.reasonCode === 'resume' ? t('Continue your work', '繼續上次的任務') : t('Start here', '由這裏開始')}
      title={title(first)} meta={timing(first)}
      description={<><p>{reason(first, t)}</p>{split(first)}</>}
      label={openLabel} disabled={pending} onOpen={() => onOpen(first)} actions={adjustments(first)} />}
    <div className="home-plan">
      <header className="home-plan-head">
        <h2 ref={heading} tabIndex={-1}><PlanCheck />{t('Today’s plan', '今日計劃')}</h2>
        {plan && <span>{plan.date} · {t('Up to ', '最多 ')}{minutes(plan.budget)}</span>}
      </header>
      {plan && <>
        {plan.items.length ? <ol role="list">{plan.items.map((item, index) => <li key={item.activityId}>
          <span className="home-step-number" aria-hidden="true">{index + 1}</span>
          <div>
            <h3 id={prefix + item.activityId}>{title(item)}</h3>
            <p><strong>{timing(item)}</strong> · {reason(item, t)}</p>
            {split(item)}
          </div>
          <button type="button" aria-describedby={prefix + item.activityId} disabled={pending}
            onClick={() => onOpen(item)}>{openLabel}</button>
          {index > 0 && adjustments(item)}
        </li>)}</ol> : <p className="today-empty">{t('No more steps fit today’s plan.', '今天的計劃暫時沒有其他合適的任務。')}</p>}
        {plan.remainingRequired > 0 && <p>{t('More unfinished tasks in your workspace', '工作區內還有未完成的任務')} · {plan.remainingRequired}</p>}
        {plan.canObserve && plan.sampleSize < 3 && <p className="today-note">
          {t('Not enough readings for a trend at this level', '同級閱讀記錄不足，暫未能顯示趨勢')} · {plan.sampleSize} / 3</p>}
        {plan.canObserve && plan.readingCoach && <ReadingCoach cards={plan.readingCoach} lang={lang} />}
        {(plan.canObserve || plan.hasHabitRecord) && <details>
          <summary ref={observations}>{t('Reading time observations', '閱讀時段觀察')}</summary>
          <p>{t('Only you can see this. We use your first reading each day after you turn this on. A pattern needs at least 14 reading days. Skipping a day is fine.',
            '只有你可以看到。開啟後會參考每天首次閱讀的時間。至少有 14 個閱讀日才會顯示規律，漏一天也沒關係。')}</p>
          {plan.habit && <p className="today-split">
            {t(`On ${plan.habit.evidenceCount} of ${plan.habit.days} reading days, you first read in the ${plan.habit.period}.`,
              `${plan.habit.days} 個閱讀日中，有 ${plan.habit.evidenceCount} 天在${{ morning: '上午', afternoon: '下午', evening: '晚上' }[plan.habit.period]}首次閱讀。`)}</p>}
          <div className="today-actions">
            {plan.canObserve && <button type="button" disabled={pending} onClick={() => change(plan.habitEnabled ? 'habit-off' : 'habit-on')}>
              {plan.habitEnabled ? t('Turn off observations', '關閉觀察') : t('Turn on observations', '開啟觀察')}</button>}
            {plan.hasHabitRecord && <button type="button" disabled={pending} onClick={() => change('habit-delete')}>
              {t('Delete observations', '刪除觀察記錄')}</button>}
          </div>
        </details>}
      </>}
      <button type="button" className="home-more" disabled={pending} onClick={() => void load()}>{t('Refresh plan', '更新計劃')}</button>
    </div>
  </section>
}
