import { useCallback, useEffect, useRef, useState } from 'react'
import { clientHeaders } from '../../../shared/client-headers'
import { ReadingError, type Lang } from '../EvidenceReading/reading-api'
import { MockPaper } from './MockPaper'
import {
  attemptsPath, drills, titles, translate, type Attempt, type Calendar, type Call, type Exam,
  type Paper, type Run, type Scheduled, type Translate,
} from './exam-practice'
import './mock-practice.css'

type Props = { lang: Lang; role: 'student' | 'teacher' | 'guardian'; userId: string }
type Open = (paper: Paper, minutes?: number, exam?: Exam) => void
type Tab = 'school' | 'road' | 'practice' | 'topics' | 'tips' | 'mock' | 'papers' | 'help'
const labels = (t: Translate): Record<Tab, string> => ({
  school: t('School tests', '校內測驗'), road: t('My road', '我的路線'), practice: t('Paper practice', '分卷練習'),
  topics: t('Topics', '主題'), tips: t('Tips', '技巧'), mock: t('Mini mock', '迷你模擬試'),
  papers: t('The papers', '認識試卷'), help: t('Exam help', '考試安排'),
})

function useAccess(owner: string) {
  const request = useRef<{ controller: AbortController; background: boolean }>()
  const receipt = useRef<{ body: string; id: string }>()
  const [error, setError] = useState(0)
  const [busy, setBusy] = useState(false)
  useEffect(() => () => request.current?.controller.abort(), [])
  const run = useCallback<Run>((operation, background = false) => {
    if (request.current) {
      if (!request.current.background || background) return
      request.current.controller.abort()
    }
    const controller = new AbortController()
    request.current = { controller, background }
    if (!background) { setBusy(true); setError(0) }
    const call: Call = async <T,>(path: string, data?: object) => {
      const signature = JSON.stringify([path, data])
      if (data && receipt.current?.body !== signature) {
        receipt.current = { body: signature, id: crypto.randomUUID() }
      }
      const response = await fetch('/api/me/exams' + path, {
        method: data ? 'POST' : 'GET', cache: 'no-store', signal: controller.signal,
        headers: { ...clientHeaders(!!data), 'X-LexiGuide-Owner': owner },
        body: data && JSON.stringify({ ...data, requestId: receipt.current?.id }),
      })
      if (!response.ok) throw new ReadingError(response.status, 'Exam practice unavailable')
      const result: T = await response.json()
      controller.signal.throwIfAborted()
      if (data) receipt.current = undefined
      return result
    }
    operation(call).catch(reason => {
      if (!controller.signal.aborted) setError(reason instanceof ReadingError ? reason.status : 1)
    }).finally(() => {
      if (request.current?.controller === controller) {
        request.current = undefined
        if (!background) setBusy(false)
      }
    })
  }, [owner])
  return { run, busy, error }
}

type FormProps = {
  t: Translate; teacher: boolean; data: Calendar; busy: boolean; exam?: Exam
  save: (path: string, body: object) => void; cancel: () => void
}

function ScheduleForm({ t, teacher, data, busy, exam, save, cancel }: FormProps) {
  const [empty, setEmpty] = useState(false)
  const names = titles(t)
  const submit = exam ? t('Save new date', '儲存新日期') : teacher ? t('Publish test', '發佈測驗') : t('Save test', '儲存測驗')
  return <form className="exam-form" onSubmit={event => {
    event.preventDefault()
    const input = new FormData(event.currentTarget)
    const dates = { date: input.get('date'), showBefore: Number(input.get('showBefore')) }
    if (exam) {
      save('/' + exam.id, { action: 'reschedule', expectedVersion: exam.version, ...dates })
      return
    }
    const topics = input.getAll('topics')
    if (!topics.length) { setEmpty(true); return }
    save('', { title: input.get('title'), topics, ...dates, ...(teacher ? { classId: input.get('classId') } : {}) })
  }}>
    <h3>{exam ? t('Reschedule', '更改日期') + ' · ' + exam.title : t('New school test', '新增校測')}</h3>
    {!exam && <>
      <label>{t('Test name', '測驗名稱')}
        <input required autoFocus maxLength={80} name="title" autoComplete="off" pattern=".*\S.*" />
      </label>
      {teacher && <label>{t('Class', '班別')}
        <select name="classId" required>{data.classes.map(id => <option key={id}>{id}</option>)}</select>
      </label>}
      <fieldset><legend>{t('What to review', '溫習範圍')}</legend>
        {drills.map(topic => <label key={topic} className="exam-pick">
          <input name="topics" type="checkbox" value={topic} onChange={() => setEmpty(false)} />{names[topic]}
        </label>)}
        {empty && <p role="alert">{t('Choose at least one activity.', '請至少選一項。')}</p>}
      </fieldset>
    </>}
    <div className="exam-columns">
      <label>{t('Test date', '測驗日期')}
        <input autoFocus={!!exam} name="date" required type="date" min={data.today} max={exam?.latest ?? data.latest}
          defaultValue={exam?.date ?? data.today} />
      </label>
      <label>{t('Show in schedule', '在日程顯示')}
        <select name="showBefore" defaultValue={exam?.showBefore ?? 0}>
          <option value="0">{t('Immediately', '立即')}</option>
          <option value="7">{t('7 days before', '提前 7 天')}</option>
          <option value="14">{t('14 days before', '提前 14 天')}</option>
        </select>
      </label>
    </div>
    <p>{t('Hong Kong dates. Choose a date on or before ', '按香港日期計算。最遲可選 ')}{exam?.latest ?? data.latest}</p>
    <div className="exam-actions">
      <button className="pilot-primary" disabled={busy}>{submit}</button>
      <button type="button" disabled={busy} onClick={cancel}>{t('Cancel', '取消')}</button>
    </div>
  </form>
}

type ScheduleProps = {
  t: Translate; teacher: boolean; data: Calendar; busy: boolean; run: Run; open: Open
  reload: () => void; replace: (next: Calendar | null) => void
}
function SchoolTests({ t, teacher, data, busy, run, open, reload, replace }: ScheduleProps) {
  const [form, setForm] = useState<Exam | 'new'>()
  const [withdraw, setWithdraw] = useState<Exam>()
  const names = titles(t)
  function save(path: string, body: object) {
    run(async call => {
      await call(path, body)
      setForm(undefined)
      setWithdraw(undefined)
      // The write is committed. A failed follow-up read must only offer a GET.
      replace(null)
      replace(await call<Calendar>(''))
    })
  }
  const manage = (item: Exam) => <div className="exam-actions">
    {withdraw?.id === item.id ? <>
      <p>{t('Remove this test from the schedule?', '確定從日程撤回這次測驗？')}</p>
      <button disabled={busy} onClick={() => save('/' + item.id, { action: 'withdraw', expectedVersion: withdraw.version })}>
        {t('Confirm withdrawal', '確認撤回')}</button>
      <button disabled={busy} onClick={() => setWithdraw(undefined)}>{t('Cancel', '取消')}</button>
    </> : <>
      <button disabled={busy} onClick={() => { setWithdraw(undefined); setForm(item) }}>{t('Reschedule', '更改日期')}</button>
      <button disabled={busy} onClick={() => setWithdraw(item)}>{t('Withdraw test', '撤回測驗')}</button>
    </>}
  </div>
  const heading = (item: Exam) => <header>
    <h3>{item.title}</h3>
    <p>{item.date} · {item.classId ?? t('My test', '我的測驗')} · {item.topics.map(topic => names[topic]).join(' · ')}</p>
  </header>
  const scheduled = (item: Scheduled) => <article key={item.id} className="exam-item">
    {heading(item)}
    {item.conflict && <strong className="exam-warning">{t('Another test on this day', '同日還有其他測驗')}</strong>}
    {item.steps.map(step => <div className="exam-actions" key={step.topic}>
      <span>{step.date} · {step.minutes} {t('min', '分鐘')}</span>
      <button disabled={busy} onClick={() => open(step.topic, 0, item)}>{names[step.topic]}</button>
    </div>)}
    {!!item.completed.length && <p>{t('Reviewed', '已溫習')} · {item.completed.map(k => names[k]).join(' · ')}</p>}
    {!!item.unscheduled.length && <p>{t('Outside your daily budget', '未能排入每日預算')} · {item.unscheduled.map(k => names[k]).join(' · ')}</p>}
    {item.editable && manage(item)}
  </article>
  const hidden = data.managed.filter(item => !data.exams.some(e => e.id === item.id))
  return <>
    <section className="exam-schedule">
      <header className="exam-actions">
        <h2>{t('School tests', '校內測驗')}</h2>
        <button disabled={busy} onClick={reload}>{t('Refresh schedule', '更新日程')}</button>
      </header>
      <p className="exam-meta">{data.today} · {t('Hong Kong', '香港')}</p>
      {!teacher && <p>{t(`Daily budget · ${data.budget} min. Available for review today · ${data.availableToday} min.`,
        `每日預算 ${data.budget} 分鐘，今天可安排 ${data.availableToday} 分鐘溫習。`)}</p>}
      {form ? <ScheduleForm key={form === 'new' ? 'new' : form.id} t={t} teacher={teacher} data={data} busy={busy}
        exam={form === 'new' ? undefined : form} save={save} cancel={() => setForm(undefined)} /> : <>
        <div className="exam-actions">
          <button disabled={busy || (teacher && !data.classes.length)} onClick={() => setForm('new')}>
            {teacher ? t('Add a class test', '新增班級測驗') : t('Add my own test', '新增個人測驗')}
          </button>
        </div>
        {!data.exams.length && !hidden.length && <p>{t('No upcoming tests.', '暫時沒有即將舉行的測驗。')}</p>}
        {data.exams.map(scheduled)}
        {hidden.map(item => <article key={item.id} className="exam-item">
          {heading(item)}
          <p>{item.showBefore ? t(`Show ${item.showBefore} days before the test`, `提前 ${item.showBefore} 天顯示`) : t('Show immediately', '立即顯示')}</p>
          {manage(item)}
        </article>)}
      </>}
    </section>
    {!teacher && <div className="exam-split">
      <section>
        <h2>{t('Short practice', '短練習')}</h2>
        {drills.map(key => <div className="exam-line exam-actions" key={key}>
          <div><strong>{names[key]}</strong><p className="exam-meta">{t('About 3 minutes', '約 3 分鐘')}</p></div>
          <button disabled={busy} onClick={() => open(key)}
            aria-label={t('Start ' + names[key].toLowerCase(), '開始' + names[key])}>{t('Start', '開始')}</button>
        </div>)}
        <p className="exam-meta">{t('Hints and local English audio are available in short practice.', '短練習提供提示及本機英語朗讀。')}</p>
      </section>
      <aside>
        <h2>{t('The night before', '測驗前一晚')}</h2>
        <p className="exam-line">{t('Pick a few words you found hard. Use each in a sentence.', '選幾個不熟悉的單詞，試着用每個詞造句。')}</p>
        <p className="exam-line">{t('Try one short answer aloud. Listen for a reason or an example.', '試着說一個簡短的答案，聽聽自己有沒有解釋原因或舉例。')}</p>
        <p className="exam-line">{t('Check the time, room and any approved arrangements with your school.', '向學校核對時間、試場及已獲批准的安排。')}</p>
      </aside>
    </div>}
  </>
}

type BridgeProps = {
  t: Translate; tab: Exclude<Tab, 'school'>; data: Calendar; open: Open; busy: boolean; navigate: (tab: Tab) => void
}
function Bridge({ t, tab, data, open, busy, navigate }: BridgeProps) {
  const names = titles(t)
  const [minutes, setMinutes] = useState(0)
  const read = data.attempts.some(item => item.paper === 'reading' && item.status === 'submitted')
  const written = data.attempts.some(item => item.paper === 'writing' && item.status === 'submitted')
  const active = data.attempts.find(item => item.mode === 'mock' && item.status === 'active')
  const start = (paper: Paper) => <button disabled={busy} onClick={() => open(paper)}>
    {t('Practise ' + names[paper].toLowerCase(), '練習' + names[paper])}
  </button>
  const papers: [Paper, string, string][] = [
    ['reading', t('Choose answers using details from the passage.', '根據短文細節選出答案。'),
      t('Find the action in the question. Look for a matching change in the passage.', '找出問題中的動作，再讀文中相應的變化。')],
    ['writing', t('Write for a particular reader and purpose.', '按特定讀者和目的寫作。'),
      t('Circle the reader and underline each thing your message needs to cover.', '圈出讀者，把訊息需要涵蓋的要點逐一畫線。')],
    ['listening', t('Listen for details and combine information.', '聆聽細節，整合資料。'),
      t('Leave room beside your first note. A later speaker may change a detail.', '在第一個筆記旁留空，方便補上後來改動的細節。')],
    ['speaking', t('Give a short response with a reason.', '簡短回應，並提出理由。'),
      t('Make one point. Pause and give a concrete example.', '說出一個重點，停一停，再舉一個具體例子。')],
  ]
  return <section className={'exam-bridge exam-' + tab}>
    <h2>{labels(t)[tab]}</h2>
    {tab === 'road' && <>
      <p>{t('Try reading, then writing. Bring both skills together in a mini mock when you feel ready.',
        '先試閱讀，再試寫作。準備好後，可在迷你模擬試結合兩項技巧。')}</p>
      <ol className="exam-route">{papers.slice(0, 2).map(([paper, skill], i) =>
        <li key={paper}><strong>{names[paper]}</strong><p>{skill}</p>
          <span className="exam-meta">{(i ? written : read) ? t('Practice submitted', '已提交練習') : t('No submission yet', '尚未提交')}</span>
        </li>)}</ol>
      <div className="exam-actions">{!read ? start('reading') : !written ? start('writing') :
        <button onClick={() => navigate('mock')}>{t('Choose a mini mock', '選擇迷你模擬試')}</button>}</div>
    </>}
    {tab === 'topics' && <>
      <article className="exam-item"><h3>{t('Nature · A changing pond', '自然 · 池塘的變化')}</h3>
        <p>{t('What would you record to compare a pond across different weeks?', '你會記錄甚麼來比較池塘每週的變化？')}</p>
        <div>{start('reading')}</div></article>
      <article className="exam-item"><h3>{t('School life · A quiet lunch', '校園生活 · 寧靜的午休')}</h3>
        <p>{t('What makes an activity work well in a library?', '怎樣的活動適合在圖書館進行？')}</p>
        <div>{start('writing')}</div></article>
    </>}
    {(tab === 'practice' || tab === 'papers' || tab === 'tips') && <>
      {tab === 'practice' && <p>{t('Try reading or writing independently. Listening and speaking open short school drills.',
        '可獨立練習閱讀或寫作。聆聽及口語會開啟校測短練習。')}</p>}
      <div className="exam-columns">{papers.map(([paper, skill, tip], i) => <article className="exam-item" key={paper}>
        <h3>{i + 1} · {names[paper]}</h3><p>{tab === 'tips' ? tip : skill}</p><div>{start(paper)}</div>
      </article>)}</div>
    </>}
    {tab === 'mock' && <>
      <p>{t('An original English passage, two reading questions and a short invitation. Work independently without hints.',
        '原創英文短文、兩道閱讀題及一封短邀請。請在沒有提示下獨立作答。')}</p>
      {active ? <button disabled={busy} onClick={() => open('both', active.minutes)}>
        {t('Continue mini mock', '繼續迷你模擬試')}</button> : <>
        <fieldset className="exam-timer"><legend>{t('Practice timer', '練習計時')}</legend>
          {[0, 20, 25].map(n => <label key={n} className="exam-pick">
            <input type="radio" name="timer" checked={minutes === n} onChange={() => setMinutes(n)} />
            {n ? t(n + ' minutes', n + ' 分鐘') : t('No timer', '不限時')}
          </label>)}
        </fieldset>
        {!!minutes && <p>{t('Time starts when you open the mock and continues if you leave.', '開啟模擬試後開始計時，離開時不會暫停。')}</p>}
        <button className="pilot-primary" disabled={busy} onClick={() => open('both', minutes)}>
          {t('Start mini mock', '開始迷你模擬試')}</button>
      </>}
    </>}
    {tab === 'help' && <>
      <p>{t('Ask your school early about the arrangements that apply to you. These practice timers do not confirm any exam arrangements.',
        '請及早向學校查詢適用的考試安排。練習的計時選項不代表已獲批任何考試安排。')}</p>
      <ul>
        <li>{t('Who can I speak to about support?', '我可以向誰查詢支援？')}</li>
        <li>{t('What records should I bring and when are they due?', '我應帶備甚麼紀錄？何時要交？')}</li>
        <li>{t('How can I check which tools are approved for each paper?', '我怎樣確認每卷可使用哪些已獲准的工具？')}</li>
      </ul>
    </>}
  </section>
}

export function MockPractice({ lang, role, userId }: Props) {
  const t = translate(lang)
  const names = titles(t)
  const tabs = labels(t)
  const teacher = role === 'teacher'
  // undefined = initial load or lost access, null = committed and awaiting refresh.
  const [data, setData] = useState<Calendar | null>()
  const [attempt, setAttempt] = useState<Attempt>()
  const [reloadKey, replaceDraft] = useState(0)
  const [tab, setTab] = useState<Tab>('school')
  const [lastDse, setLastDse] = useState<Exclude<Tab, 'school'>>('road')
  const heading = useRef<HTMLHeadingElement>(null)
  const { run, busy, error } = useAccess(userId)
  const denied = [401, 403, 404].includes(error)
  const reload = useCallback((background = false, resume = false) => {
    run(async call => {
      const next = await call<Calendar>('')
      setData(next)
      const live = resume && next.attempts.find(row => row.mode === 'mock' && row.status === 'active')
      if (live) {
        setTab('mock')
        setAttempt(await call<Attempt>(attemptsPath + live.id))
      }
    }, background)
  }, [run])
  useEffect(() => { reload(false, true) }, [reload])
  useEffect(() => {
    const refresh = () => { if (!document.hidden && !error && !attempt) reload(true) }
    const interval = window.setInterval(refresh, 15000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [reload, attempt, error])
  useEffect(() => {
    if (denied) { setData(undefined); setAttempt(undefined) }
  }, [denied])
  useEffect(() => {
    if (!attempt) heading.current?.focus()
  }, [attempt])
  const open: Open = (paper, minutes = 0, exam) => {
    const mode = paper === 'both' ? 'mock' : paper === 'reading' || paper === 'writing' ? 'paper' : 'drill'
    run(async call => setAttempt(await call<Attempt>('/attempts', {
      mode, paper, minutes, ...(exam && { examId: exam.id, examVersion: exam.version }),
    })))
  }
  function back() {
    setAttempt(undefined)
    // Save-and-leave can finish inside an active request. Wait for the write lock to clear.
    window.setTimeout(() => { if (heading.current) reload() }, 0)
  }
  function retry() {
    if (!attempt) { reload(); return }
    run(async call => {
      const latest = await call<Attempt>(attemptsPath + attempt.id)
      setAttempt(latest)
      replaceDraft(key => key + 1)
    })
  }
  return <section className="mock-practice" aria-busy={busy}>
    {!attempt && <header>
      <h1 tabIndex={-1} ref={heading}>{t('Exam practice', '考試練習')}</h1>
      <p>{teacher ? t('Publish a test to your class. Practice answers stay private.', '發佈班級測驗。練習答案只供學生本人查看。')
        : t('Original practice for school tests and DSE skills. Your results describe this practice only.',
          '原創校測及 DSE 技巧練習。結果只反映本次練習表現。')}</p>
    </header>}
    {!!error && <div className="exam-actions" role="alert">
      <p>{data === null && !denied ? t('Changes saved. Refresh the schedule to see them.', '更改已儲存，請更新日程查看。')
        : error === 409 ? t('Time or progress changed. Load the latest saved version to continue.', '時間或進度有變，請載入最新儲存版本。')
        : error === 400 ? t('Check the fields and try again.', '請核對填寫的資料後重試。')
          : t('Unable to update. Check your access and connection.', '未能更新，請核對權限和網絡連線。')}</p>
      <button disabled={busy} onClick={retry}>{data === null && !denied
        ? t('Refresh schedule', '更新日程') : t('Load saved version', '載入已儲存版本')}</button>
    </div>}
    {!data && !error && <p role="status">{t('Checking your schedule…', '正在核對日程…')}</p>}
    {data && !denied && (attempt ? <MockPaper key={attempt.id + reloadKey} lang={lang} attempt={attempt} busy={busy || error === 409}
      run={run} update={setAttempt} back={back} /> : <>
      {!teacher && <nav className="exam-tabs" aria-label={t('School tests and DSE skills', '校測及 DSE 技巧')}>
        <button disabled={busy} aria-pressed={tab === 'school'} onClick={() => {
          if (tab !== 'school') setLastDse(tab)
          setTab('school')
        }}>{tabs.school}</button>
        <button disabled={busy} aria-pressed={tab !== 'school'} onClick={() => {
          if (tab === 'school') setTab(lastDse)
        }}>{t('DSE zone', 'DSE 專區')}</button>
      </nav>}
      {tab !== 'school' && <nav className="exam-tabs" aria-label={t('DSE skills', 'DSE 技巧')}>
        {(Object.keys(tabs) as Tab[]).filter(key => key !== 'school').map(key => <button key={key} disabled={busy}
          aria-pressed={key === tab} onClick={() => setTab(key)}>{tabs[key]}</button>)}
      </nav>}
      {tab === 'school' ? <SchoolTests t={t} teacher={teacher} data={data} busy={busy} run={run} open={open}
        reload={() => reload()} replace={setData} /> :
        <Bridge key={tab} tab={tab} t={t} data={data} open={open} busy={busy} navigate={setTab} />}
      {!!data.attempts.length && <section className="pilot-paper">
        <h2>{t('Recent practice', '最近練習')}</h2>
        {data.attempts.map(row => <div className="exam-actions" key={row.id}>
          <span>{names[row.paper]} · {row.minutes ? t(row.minutes + ' min', row.minutes + ' 分鐘') : t('No timer', '不限時')}
            {' · '}{new Date(row.startedMs).toLocaleDateString(lang === 'en' ? 'en-GB' : 'zh-HK', { timeZone: 'Asia/Hong_Kong' })}</span>
          <button disabled={busy} onClick={() => run(async call => setAttempt(await call<Attempt>(attemptsPath + row.id)))}>
            {row.status === 'active' ? t('Resume', '繼續') : t('Review attempt', '回看練習')}
          </button>
        </div>)}
      </section>}
    </>)}
  </section>
}
