import { useCallback, useEffect, useRef, useState } from 'react'
import { clientHeaders } from '../../../shared/client-headers'
import { ReadingError, type Lang } from '../EvidenceReading/reading-api'
import { ChinesePassage } from './ChinesePassage'
import './chinese-subject.css'

type Props = { lang: Lang; role: 'student' | 'teacher' | 'guardian'; userId: string }
const sections = { home: '主頁', reading: '閱讀', classical: '文言', words: '字詞', writing: '寫作', me: '我' }
type Tab = keyof typeof sections
type Activity = Exclude<Tab, 'me' | 'home'>
type Answer = string | number | number[]
type Step = { prompt: string; skill: string; hints: string[]; choices?: string[]; checks?: string[] }
type Result = { answer: Answer; feedback: string; matched: boolean | null; evidence?: string }
type Task = {
  title: string; origin: string; revision: number; version: number; lines: string[]; notes: string[]
  steps: Step[]; history: Result[]
}
type Preview = {
  userId: string; subject: 'zh-Hant'; source: 'practice'; reviewStatus: 'pending'
  retentionDays: number
  tasks: Record<Activity, Task>
  skills: { subject: 'zh-Hant'; skill: string; attempted: number; graded: number; matched: number }[]
}
type Submission = Pick<Preview, 'subject' | 'source'> & {
  task: Activity; revision: number; expectedVersion: number; answer: Answer
}

function usePractice(userId: string) {
  const [preview, setPreview] = useState<Preview>()
  const [error, setError] = useState(0)
  const [busy, setBusy] = useState(true)
  const active = useRef<AbortController>()
  const pending = useRef<{ command: string; id: string }>()
  const load = useCallback(async (submission?: Submission) => {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    setError(0)
    async function request(body?: string) {
      const response = await fetch('/api/me/chinese', {
        method: body ? 'POST' : 'GET', body, signal: controller.signal, cache: 'no-store',
        headers: { ...clientHeaders(!!body), 'X-LexiGuide-Owner': userId },
      })
      if (!response.ok) throw new ReadingError(response.status, 'Chinese practice unavailable')
      return response
    }
    try {
      if (submission) {
        const command = JSON.stringify(submission)
        if (command !== pending.current?.command) pending.current = { command, id: crypto.randomUUID() }
        await request(JSON.stringify({ ...submission, requestId: pending.current.id }))
      }
      const state: Preview = await (await request()).json()
      controller.signal.throwIfAborted()
      if (state.userId !== userId || state.subject !== 'zh-Hant' || state.source !== 'practice'
        || state.reviewStatus !== 'pending') throw new ReadingError(404, 'Preview unavailable')
      pending.current = undefined
      setPreview(state)
    } catch (reason) {
      if (controller.signal.aborted) return
      const status = reason instanceof ReadingError ? reason.status : 1
      if ([401, 403, 404].includes(status)) setPreview(undefined)
      setError(status)
    } finally {
      if (active.current === controller) {
        active.current = undefined
        setBusy(false)
      }
    }
  }, [userId])
  useEffect(() => {
    void load()
    return () => { active.current?.abort(); active.current = undefined }
  }, [load])
  return { preview, error, busy, load }
}

function Exercise({ step, version, total, save, busy, writing }: {
  step: Step; version: number; total: number; save: (value: Answer) => void; busy: boolean; writing: boolean
}) {
  const [hints, setHints] = useState(0)
  return <form className="cn-question" onSubmit={event => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    if (step.choices) save(Number(data.get('choice')))
    else if (step.checks) save(data.getAll('check').map(Number))
    else save(String(data.get('writing')).trim())
  }}>
    <h3>{writing ? `第 ${version + 1} 步，共 ${total} 步` : `第 ${version + 1} 題，共 ${total} 題`} · {step.skill}</h3>
    <fieldset disabled={busy}>
      <legend>{step.prompt}</legend>
      {step.choices?.map((choice, index) => <label key={index}>
        <input required type="radio" name="choice" value={index} />{choice}
      </label>)}
      {step.checks?.map((check, index) => <label key={index}>
        <input required type="checkbox" name="check" value={index} />{check}
      </label>)}
      {!step.choices && !step.checks && <>
        <label htmlFor="cn-text">{step.skill}（最多 500 字）</label>
        <textarea id="cn-text" name="writing" required maxLength={500} autoComplete="off" spellCheck={false}
          onChange={e => e.target.setCustomValidity(e.target.value.trim() ? '' : '請輸入文字。')} />
        <p>只用虛構資料。請先儲存這一步再離開，未儲存的文字會丟失。</p>
      </>}
    </fieldset>
    {!!hints && <ol className="cn-hints" aria-live="polite">
      {step.hints.slice(0, hints).map(hint => <li key={hint}>{hint}</li>)}
    </ol>}
    <div className="cn-actions">
      {hints < step.hints.length && <button type="button" onClick={() => setHints(hints + 1)}>
        {hints ? '下一個提示' : '顯示提示'}</button>}
      <button className="pilot-primary" disabled={busy}>
        {step.choices ? '核對答案' : step.checks ? '完成自查' : '儲存這一步'}
      </button>
    </div>
  </form>
}

function Feedback({ task, index }: { task: Task; index: number }) {
  const { answer, matched, feedback, evidence } = task.history[index]
  const step = task.steps[index]
  return <section className="cn-feedback">
    <h3>{step.skill} · {matched === null ? '已記錄' : matched ? '答對了' : '再看看線索'}</h3>
    <p>{step.prompt}</p>
    <p className="cn-answer">{typeof answer === 'number' ? step.choices?.[answer]
      : typeof answer === 'string' ? answer : '已逐項核對'}</p>
    {evidence && <blockquote>原文「{evidence}」</blockquote>}
    <p>{feedback}</p>
  </section>
}

function StudentPreview({ lang, userId }: Pick<Props, 'lang' | 'userId'>) {
  const { preview, busy, error, load } = usePractice(userId)
  const [tab, setTab] = useState<Tab>('home')
  const [focusResult, setFocusResult] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const result = useRef<HTMLDivElement>(null)
  const activity = tab === 'home' || tab === 'me' ? undefined : tab
  const task = activity && preview?.tasks[activity]
  const step = task?.steps[task.version]
  useEffect(() => { heading.current?.focus() }, [tab])
  useEffect(() => {
    if (!busy && focusResult && !error) {
      result.current?.focus()
      setFocusResult(false)
    }
  }, [busy, error, focusResult])
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const tabs = Object.keys(sections) as Tab[]
  return <section className="chinese-subject" data-subject="zh-Hant" aria-busy={busy}>
    <header>
      <p className="lesson-kicker">{t('Synthetic preview', '合成資料預覽')} · <span lang="zh-Hant">自編樣例，待中文教師審核</span></p>
      <h1>{t('Chinese subject', '中文科')}</h1>
      <p>{t('Private practice. Progress is separate from English, assessments and exams.',
        '個人練習。進度與英文科、獨立測量及模擬試分開記錄。')}</p>
    </header>
    {!!error && <div role="alert" className="pilot-paper">
      {error === 409 ? t('Another device saved first. Copy any unsaved text before refreshing.',
        '另一部裝置已先儲存。請複製未儲存的文字，再更新進度。')
        : t('Could not confirm the latest progress. Check your access and connection.',
          '未能確認最新進度，請檢查權限及網絡連線。')}
      <button disabled={busy} onClick={() => void load()}>{t('Refresh progress', '更新進度')}</button>
    </div>}
    {busy && <p role="status">{t('Checking progress…', '正在核對進度…')}</p>}
    {preview && <div lang="zh-Hant" className="cn-body">
      <nav aria-label="中文科">{tabs.map(id => <button key={id} aria-pressed={id === tab} disabled={busy}
        onClick={() => setTab(id)}>{sections[id]}</button>)}</nav>
      <section className="pilot-paper">
        <h2 ref={heading} tabIndex={-1}>{task ? task.title : tab === 'home' ? '今天想練習甚麼？' : '我的中文科進度'}</h2>
        {tab === 'home' && <>
          <p>四份自編練習，每一步儲存後都可以換裝置繼續。每份練習由首次作答起保留 {preview.retentionDays} 天。</p>
          <div className="cn-menu">{(Object.keys(preview.tasks) as Activity[]).map(id => {
            const item = preview.tasks[id]
            return <button key={id} disabled={busy} onClick={() => setTab(id)}>
              <span>{sections[id]} · {item.title}</span>
              <small>{item.version === item.steps.length ? '回看' : item.version ? '繼續' : '開始'} · {item.version} / {item.steps.length}</small>
            </button>
          })}</div>
        </>}
        {tab === 'me' && <>
          <p>選擇題只顯示這次的練習結果。寫作步驟只記錄進度，不會自動評分。</p>
          {!preview.skills.length && <p>尚未作答。到主頁選一份練習吧。</p>}
          {preview.skills.map(row => <div className="pilot-row" key={row.subject + row.skill}>
            <strong>{row.skill}</strong>
            <span>{row.graded ? `答對 ${row.matched} / ${row.graded} 題` : `已記錄 ${row.attempted} 步`}</span>
          </div>)}
          <button disabled={busy} onClick={() => void load()}>更新進度</button>
        </>}
        {activity && task && <>
          <p>{task.origin} · 第 {task.revision} 版</p>
          <ChinesePassage key={activity} lines={task.lines} notes={task.notes} />
          {task.version > 1 && <details open={activity === 'writing'}>
            <summary>回看之前的作答（{task.version - 1}）</summary>
            {task.history.slice(0, -1).map((_, index) => <Feedback key={index} task={task} index={index} />)}
          </details>}
          {!!task.version && <div ref={result} tabIndex={-1} aria-live="polite">
            <Feedback task={task} index={task.version - 1} />
          </div>}
          {step ? <Exercise key={activity + task.version} step={step} version={task.version} total={task.steps.length}
            busy={busy} writing={activity === 'writing'} save={answer => {
              setFocusResult(true)
              void load({ subject: preview.subject, source: preview.source, task: activity,
                expectedVersion: task.version, revision: task.revision, answer })
            }} /> : <div className="cn-actions">
              <strong>已完成這份練習。</strong><button onClick={() => setTab('me')}>查看我的進度</button>
            </div>}
        </>}
      </section>
    </div>}
  </section>
}

export function ChineseSubject({ lang, role, userId }: Props) {
  return role === 'student' ? <StudentPreview key={userId} lang={lang} userId={userId} /> : null
}
