import { useCallback, useEffect, useRef, useState } from 'react'
import { clientHeaders } from '../../../shared/client-headers'
import { ReadingError, type Lang } from '../EvidenceReading/reading-api'
import { ChineseReading, ChineseClassical, ChineseWords, ChineseWriting, blankDrafts, OralCheck } from './ChineseLessons'
import { BookCart } from './PracticeArt'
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

function Exercise({ step, version, total, save, busy, writing, draft, edit }: {
  draft: string; edit: (draft: string) => void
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
          value={draft} onChange={e => {
            e.target.setCustomValidity(e.target.value.trim() ? '' : '請輸入文字。')
            edit(e.target.value)
          }} />
        <p className="cn-meta">只用虛構資料。離開中文科前請先儲存這一步。</p>
        <OralCheck text={draft} />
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

const order: Activity[] = ['reading', 'words', 'classical', 'writing']
const lessons = { reading: ChineseReading, words: ChineseWords, classical: ChineseClassical, writing: ChineseWriting }
type Open = (id: Tab, start?: number) => void

function progressLabel(task: Task) {
  return task.version ? `已儲存 ${task.version} / ${task.steps.length} 步` : '可同步題組'
}

const shortcuts: [Activity, number, string, string, string][] = [
  ['words', 0, '晴・清・請・情', '換部首', '字形相似，看部首分辨意思。'],
  ['words', 1, '生字 ／ 陌生', '一字兩義', '讀讀不同的詞，找出相同的意思。'],
  ['writing', 1, '雖然……仍然……', '句子鐵路', '把字卡排成一句話。'],
  ['writing', 0, '聽日 → 明天', '口語變書面語', '把口信寫成一則通知。'],
]

function ChineseHome({ preview, busy, open }: { preview: Preview; busy: boolean; open: Open }) {
  const tasks = preview.tasks
  const active = order.filter(id => tasks[id].version < tasks[id].steps.length)
  const next = active.find(id => tasks[id].version > 0) ?? active[0]
  const today = order.slice(0, 3)
  const done = today.filter(id => !active.includes(id)).length
  return <>
    {next && <section className="cn-feature" aria-label="今天的推薦">
      <div>
        <p>今天的中文 · {progressLabel(tasks[next])}</p>
        <h2>{sections[next]}《{tasks[next].title}》</h2>
        <p>第 {tasks[next].version + 1} 步 · {tasks[next].steps[tasks[next].version].skill}</p>
        <div className="cn-actions">
          <button className="pilot-primary" disabled={busy} onClick={() => open(next)}>
            {tasks[next].version ? '繼續' : '開始'}{sections[next]}
          </button>
          <span>可用本機粵語朗讀</span>
        </div>
      </div>
      <BookCart />
    </section>}
    <section aria-label="今天三小步">
      <header className="cn-actions">
        <h2>{next ? '今天三小步' : '四份練習都完成了'}</h2><span>{done} / 3</span>
      </header>
      <div className="cn-menu">{today.map((id, index) => {
        const item = tasks[id]
        const current = item.steps[item.version]
        const action = current ? item.version ? '繼續' : '開始' : '回看'
        return <article key={id}>
          <span aria-hidden="true">{index + 1}</span>
          <div>
            <p>{sections[id]} · {progressLabel(item)}</p>
            <h3>《{item.title}》</h3>
            <p>{current?.skill ?? '已完成'}</p>
            <button disabled={busy} onClick={() => open(id)} aria-label={action + '《' + item.title + '》'}>
              {action}
            </button>
          </div>
        </article>
      })}</div>
    </section>
    <div className="cn-pair">
      <section className="cn-dictation cn-stack">
        <h2>準備默書 · 《{tasks.classical.title}》</h2>
        <p className="cn-example">夜雨，道暗，童子＿＿立於門內。</p>
        <p>私人自練 · 聽原句，查字義，譯成白話，再遮住默。</p>
        <button className="pilot-primary" disabled={busy} onClick={() => open('classical', 3)}>試着默一次</button>
      </section>
      <section className="cn-stack">
        <h2>讀與寫</h2>
        <div className="pilot-row">
          <div><h3>中文學會參觀通告</h3><p className="cn-meta">私人自練 · 找出支持答案的句子</p></div>
          <button disabled={busy} onClick={() => open('reading', 1)}>打開</button>
        </div>
        <div className="pilot-row">
          <div><h3>{tasks.writing.title}</h3><p className="cn-meta">寫作 · {progressLabel(tasks.writing)}</p></div>
          <button disabled={busy} onClick={() => open('writing')}>{active.includes('writing') ? '去寫' : '回看'}</button>
        </div>
        <div className="pilot-row">
          <div><h3>周記 · 雨天</h3><p className="cn-meta">臨時周記 · 離開中文科或重新整理會清除草稿</p></div>
          <button disabled={busy} onClick={() => open('writing', 2)}>寫周記</button>
        </div>
      </section>
    </div>
    <section>
      <h2>練一種能力</h2>
      <div className="cn-shortcuts">{shortcuts.map(([id, start, text, label, help]) =>
        <button key={label} disabled={busy} onClick={() => open(id, start)}>
          <b>{text}</b><strong>{label}</strong><span>{help}</span>
          <span className="cn-scope">{id === 'writing' && start === 0 ? progressLabel(tasks.writing) : '私人自練'}</span>
        </button>)}</div>
    </section>
    <p className="cn-meta">私人練習 · 與英文科及評核分開。題組儲存後可換裝置繼續，由首次作答起保留 {preview.retentionDays} 天。自練不會同步。</p>
  </>
}

const colours = { 米白: '#fffdf8', 淺黃: '#faeab6', 淺粉: '#f4ded2', 淺藍: '#dbeaec', 淺綠: '#cfe3d9' }

function ChineseProfile({ preview, busy, open, refresh, colour, customise }: {
  preview: Preview; busy: boolean; open: Open; refresh: () => void
  colour: keyof typeof colours; customise: (key: keyof typeof colours) => void
}) {
  const done = order.filter(id => preview.tasks[id].steps.length === preview.tasks[id].version)
  const tried = order.filter(id => preview.tasks[id].version)
  return <div className="cn-pair">
    <section className="cn-stack">
      <h2>我的中文作品</h2>
      {!tried.length && <p>尚未作答。到主頁選一份練習吧。</p>}
      <div className="cn-shelf">{tried.map(id => <button key={id} onClick={() => open(id)} disabled={busy}>
        <strong>{preview.tasks[id].title}</strong>
        <span>{sections[id]} · {preview.tasks[id].version} / {preview.tasks[id].steps.length} 步</span>
      </button>)}</div>
      <h2>完成記錄</h2>
      {!done.length ? <p className="cn-meta">每完成一份題組，這裏便會顯示一枚章。</p>
        : <div className="cn-actions">{done.map(id => <span className="cn-stamp" key={id}>{sections[id]}</span>)}</div>}
      <h2>已練習的能力</h2>
      <p className="cn-meta">只顯示中文題組。寫作步驟只記錄進度，不會自動評分。</p>
      {preview.skills.map(row => <div className="pilot-row" key={row.subject + row.skill}>
        <strong>{row.skill}</strong>
        <span>{row.graded ? `答對 ${row.matched} / ${row.graded} 題` : `已記錄 ${row.attempted} 步`}</span>
      </div>)}
      <button disabled={busy} onClick={refresh}>更新進度</button>
    </section>
    <section className="cn-stack">
      <h2>設計個人頁</h2>
      <div className="cn-profile" style={{ backgroundColor: colours[colour] }}>
        <BookCart />
        <strong>中文科 · 已完成 {done.length} / {order.length} 份題組</strong>
      </div>
      <p>背景顏色</p>
      <div className="cn-actions cn-colours">{(Object.keys(colours) as (keyof typeof colours)[]).map(name =>
        <button key={name} aria-label={name} aria-pressed={colour === name} onClick={() => customise(name)}
          style={{ backgroundColor: colours[name] }}>{colour === name ? '✓' : ''}</button>)}</div>
      <p className="cn-meta">背景只在這次使用中文科時生效。</p>
    </section>
  </div>
}

function Workspace({ preview, busy, load, error }: ReturnType<typeof usePractice> & { preview: Preview }) {
  const [tab, setTab] = useState<Tab>('home')
  const [start, setStart] = useState<number>()
  const [colour, customise] = useState<keyof typeof colours>('米白')
  const [drafts, setDrafts] = useState(blankDrafts)
  const [focusResult, setFocusResult] = useState(false)
  const content = useRef<HTMLDivElement>(null)
  const result = useRef<HTMLDivElement>(null)
  const activity = tab === 'home' || tab === 'me' ? undefined : tab
  const task = activity && preview.tasks[activity]
  const Lesson = activity && lessons[activity]
  const step = task?.steps[task.version]
  const change = (patch: Partial<typeof drafts>) => setDrafts(previous => ({ ...previous, ...patch }))
  const open: Open = (id, mode) => {
    setStart(mode)
    setTab(id)
    setFocusResult(false)
    if (content.current) content.current.focus()
  }
  useEffect(() => {
    if (!busy && focusResult && !error) {
      result.current?.focus()
      setFocusResult(false)
    }
  }, [busy, error, focusResult])
  const tabs = Object.keys(sections) as Tab[]
  return <div lang="zh-Hant" className="cn-body">
    <nav aria-label="中文科">{tabs.map(id => <button key={id} aria-pressed={id === tab} disabled={busy}
      onClick={() => open(id)}>{sections[id]}</button>)}</nav>
    <div tabIndex={-1} ref={content} className="cn-content">
      {tab === 'home' && <ChineseHome preview={preview} open={open} busy={busy} />}
      {tab === 'me' && <>
        <h2>我的中文科進度</h2>
        <ChineseProfile preview={preview} open={open} busy={busy} refresh={() => void load()}
          colour={colour} customise={customise} />
      </>}
      {activity && task && Lesson && <Lesson key={activity + '-' + start} task={task} start={start} busy={busy}
        drafts={drafts} change={change}>
        <section className="cn-work">
          <div className="cn-stack cn-sync">
            <strong>同步題組 · 《{task.title}》 · 第 {task.revision} 版</strong>
            <p className="cn-meta">{progressLabel(task)} · {step ? '核對或儲存後才記入個人進度。' : '可在其他裝置回看。'}</p>
          </div>
          {task.version > 1 && <details open={activity === 'writing'}>
            <summary>回看之前的作答（{task.version - 1}）</summary>
            {task.history.slice(0, -1).map((_, index) => <Feedback key={index} task={task} index={index} />)}
          </details>}
          {!!task.version && <div ref={result} tabIndex={-1} aria-live="polite">
            <Feedback task={task} index={task.version - 1} />
          </div>}
          {step ? <Exercise key={activity + task.version} step={step} version={task.version} total={task.steps.length}
            draft={drafts.step === task.version ? drafts.saved : ''} edit={saved => change({ saved, step: task.version })}
            busy={busy} writing={activity === 'writing'} save={answer => {
              setFocusResult(true)
              void load({ subject: preview.subject, source: preview.source, task: activity,
                expectedVersion: task.version, revision: task.revision, answer })
            }} /> : <div className="cn-actions">
              <strong>已完成這份練習。</strong><button onClick={() => open('me')}>查看我的進度</button>
            </div>}
        </section>
      </Lesson>}
    </div>
  </div>
}

function StudentPreview({ lang, userId }: Pick<Props, 'lang' | 'userId'>) {
  const state = usePractice(userId)
  const { preview, busy, error, load } = state
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  return <section className="chinese-subject" data-subject="zh-Hant" aria-busy={busy}>
    <header className="cn-actions cn-top">
      <h1>{t('Chinese subject', '中文科')}</h1>
      <p className="cn-meta">{t('Preview', '試用版')} · <span lang="zh-Hant">自編樣例，待中文教師審核</span></p>
    </header>
    {!!error && <div role="alert" className="pilot-paper">
      {error === 409 ? t('Another device saved first. Copy any unsaved text before refreshing.',
        '另一部裝置已先儲存。請複製未儲存的文字，再更新進度。')
        : t('Could not confirm the latest progress. Check your access and connection.',
          '未能確認最新進度，請檢查權限及網絡連線。')}
      <button disabled={busy} onClick={() => void load()}>{t('Refresh progress', '更新進度')}</button>
    </div>}
    {busy && <p role="status">{t('Checking progress…', '正在核對進度…')}</p>}
    {preview && <Workspace {...state} preview={preview} />}
  </section>
}

export function ChineseSubject({ lang, role, userId }: Props) {
  return role === 'student' ? <StudentPreview key={userId} lang={lang} userId={userId} /> : null
}
