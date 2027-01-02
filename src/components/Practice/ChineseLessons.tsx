import { useRef, useState, type ReactNode } from 'react'
import { ChinesePassage, Listen } from './ChinesePassage'
import { characters, definitions, evidence, meanings, radicals, sentences, spoken, translations, trip,
  type Assembly, type Quiz } from './ChinesePractice'

type Lesson = {
  title: string; origin: string; lines: string[]; notes: string[]; version: number; revision: number
}
type Props = { task: Lesson; children: ReactNode; busy: boolean; start?: number }

function Modes({ labels, value, change, busy }: {
  labels: string[]; value: number; change: (index: number) => void; busy: boolean
}) {
  return <div className="cn-modes cn-actions">
    {labels.map((name, index) => <button key={name} aria-pressed={value === index}
      disabled={busy} onClick={() => change(index)}>{name}</button>)}
  </div>
}

function PracticeNote() {
  return <p className="cn-meta">自練 · 只在此頁練習，不計入題組進度。</p>
}

function EvidenceLesson({ task, notice, children }: { task: Lesson; notice: boolean; children: ReactNode }) {
  const first = useRef<HTMLButtonElement>(null)
  const confirm = useRef<HTMLButtonElement>(null)
  const [started, setStarted] = useState(false)
  const [index, setIndex] = useState(0)
  const [selected, setSelected] = useState<number>()
  const [checked, setChecked] = useState(false)
  const [hint, setHint] = useState(false)
  const prompts = notice ? evidence.notice : evidence.story
  const lines = notice ? trip : task.lines
  const [question, line, clue] = prompts[index]
  const correct = checked && selected === line
  const last = index === prompts.length - 1
  function choose(value?: number) {
    setSelected(value)
    setChecked(false)
  }
  function advance() {
    setStarted(!correct || !last)
    setIndex(correct && !last ? index + 1 : 0)
    setHint(false)
    choose()
  }
  return <div className="cn-activity cn-reading">
    <ChinesePassage lines={lines} first={first} selected={selected} select={started ? choose : undefined}
      confirm={selected && !correct ? () => confirm.current?.focus() : undefined} />
    <div className="cn-stack">
      <section className="cn-work" aria-label="選句自練">
        {!started ? <>
          <h3>先讀，或先聽</h3>
          <p>按有虛線的詞語，看看意思和例句。讀完後找出支持答案的句子。</p>
          <p className="cn-meta">私人自練 · 共 {prompts.length} 題，不計時，不記分，不會同步。</p>
          <button className="pilot-primary" onClick={advance}>準備好了</button>
        </> : <>
          <p className="cn-meta">私人自練 · 第 {index + 1} 題，共 {prompts.length} 題</p>
          <h3>{question}</h3>
          {selected ? <blockquote className="cn-quote">第 {selected} 句「{lines[selected - 1]}」</blockquote>
            : <p>按原文前的數字，選一句作為證據。</p>}
          <div aria-live="polite">
            {hint && !correct && <p>{clue}</p>}
            {checked && <strong>{correct ? '找到證據了！' : '再找找，試試另一句。'}</strong>}
          </div>
          {correct ? <button className="pilot-primary" onClick={advance}>{last ? '完成選句' : '下一題'}</button>
            : <div className="cn-actions">
              <button className="cn-jump" onClick={() => first.current?.focus()}>回原文選句</button>
              <button ref={confirm} className="pilot-primary" disabled={!selected} onClick={() => setChecked(true)}>這是我的證據</button>
              <button aria-pressed={hint} onClick={() => setHint(!hint)}>給我提示</button>
            </div>}
        </>}
      </section>
      {!notice && children}
    </div>
  </div>
}

export function ChineseReading({ task, children, busy, start = 0 }: Props) {
  const [mode, setMode] = useState(start)
  return <>
    <div className="cn-actions cn-title">
      <div>
        <h2>{mode ? '中文學會參觀通告' : task.title}</h2>
        <p className="cn-meta">{mode ? '實用文 · 找出日期、地點和規則' : task.origin + ' · 從行動推斷心意'}</p>
      </div>
      <Modes labels={['記敘文', '實用文']} value={mode} change={setMode} busy={busy} />
    </div>
    <EvidenceLesson key={mode} task={task} notice={!!mode}>{children}</EvidenceLesson>
  </>
}

function QuizRound({ items, kind, next }: { items: Quiz[]; kind: '古義' | '辨形' | '辨義'; next?: () => void }) {
  const [index, setIndex] = useState(0)
  const [picked, setPicked] = useState('')
  const [focus, context, options, correct, reason] = items[index]
  const [start, end] = context.split(focus)
  const last = index === items.length - 1
  function advance() {
    if (last && next) return next()
    setPicked('')
    setIndex(last ? 0 : index + 1)
  }
  return <div className="cn-stack">
    <p className="cn-meta">{index + 1} / {items.length}</p>
    <h3 className="cn-example">{start}{end !== undefined && <><mark>{focus}</mark>{end}</>}</h3>
    <p>{kind === '古義' ? '標示的字在這裏是甚麼意思？' : kind === '辨義' ? `哪個詞語的「${focus}」意思相同？`
      : `這些字都有「${focus}」，看看另一邊的部首。空格應填哪個字？`}</p>
    <div className="cn-actions cn-tiles">{options.map(option =>
      <button key={option} aria-pressed={option === picked} onClick={() => setPicked(option)}>{option}</button>)}</div>
    <p role="status">{picked && (picked === correct ? '解釋正確！' + reason : '再看一看，把答案放回原句試試。')}</p>
    {picked === correct && <button className="pilot-primary" onClick={advance}>
      {!last ? '下一題' : next ? '下一步' : '再練一次'}</button>}
    <PracticeNote />
  </div>
}

function Recite({ lines, recall, next }: { lines: string[]; recall: boolean; next: () => void }) {
  const [index, setIndex] = useState(0)
  const [show, setShow] = useState(false)
  const line = lines[index]
  const last = index === lines.length - 1
  function move() {
    if (last) return next()
    setShow(false)
    setIndex(index + 1)
  }
  return <section className="cn-stack">
    <p className="cn-meta">第 {index + 1} 句，共 {lines.length} 句</p>
    <h3 className="cn-example">{recall && !show ? line.slice(0, 2) + '……' : line}</h3>
    <Listen key={index} text={line} label="聽這一句" />
    <p>{recall ? '用開頭兩字做提示，試着背出原句，再揭開核對。' : '試着用自己的話說一次，再對照白話。'}</p>
    {show && <p className="cn-feedback" role="status">{translations[index]}</p>}
    <div className="cn-actions">
      <button aria-pressed={show} onClick={() => setShow(!show)}>{show ? '再遮住' : recall ? '揭開答案' : '看白話'}</button>
      <button className="pilot-primary" onClick={move}>{last ? '下一步' : '下一句'}</button>
    </div>
    <PracticeNote />
  </section>
}

export function ChineseClassical({ task, busy, children, start = 0 }: Props) {
  const [mode, setMode] = useState(start)
  return <div className="cn-activity cn-classical">
    <h2>{task.title}</h2>
    <p className="cn-meta">文言四小步 · {task.origin} · 第 {task.revision} 版</p>
    <p className="cn-meta">四步都是私人自練。要儲存進度，請到「聽和看」下方的同步題組作答。</p>
    <Modes labels={['聽和看', '一字變兩字', '譯成白話', '遮住默']} value={mode} change={setMode} busy={busy} />
    {mode === 0 && <>
      <ChinesePassage lines={task.lines} notes={task.notes} classical />
      <p>逐句聽一次，按有虛線的字查看意思。</p>
      <button className="pilot-primary" onClick={() => setMode(1)}>下一步</button>
    </>}
    {mode === 1 && <QuizRound items={definitions} kind="古義" next={() => setMode(2)} />}
    {mode >= 2 && <Recite key={mode} lines={task.lines} recall={mode === 3} next={() => setMode(mode === 3 ? 0 : 3)} />}
    {mode === 0 && children}
  </div>
}

function Assemble({ parts, index, value, update, next }: {
  parts: boolean; index: number; value: string[]; update: (values: string[]) => void; next: (index: number) => void
}) {
  const series: Assembly[] = parts ? characters : sentences
  const { target, hint, pieces, solution } = series[index]
  const [checked, setChecked] = useState(false)
  const ready = value.length === solution.length
  const correct = ready && solution.every((word, i) => value[i] === word)
  function choose(values: string[]) {
    setChecked(false)
    update(values)
  }
  return <section className="cn-stack">
    <p className="cn-meta">{index + 1} / {series.length}</p>
    <h3>{parts ? '聽一聽，用兩個部件砌出這個字' : '把字卡連成一句'}</h3>
    {parts && <>
      <p>提示 · {hint}</p>
      <Listen key={index} text={target} />
    </>}
    <div className={parts ? 'cn-actions cn-slots' : 'cn-rail'} aria-live="polite">
      {parts ? solution.map((_, i) => <span key={i}>{value[i]}</span>) : value.join('') || '句子會在這裏組成'}
    </div>
    <div className="cn-actions cn-tiles">{pieces.map(word => <button key={word}
      disabled={ready || value.includes(word)} onClick={() => choose([...value, word])}>{word}</button>)}</div>
    {checked && <p role="status">{correct ? parts ? `合起來就是「${target}」！` : '句子排好了！'
      : parts ? '再試一試。先選左邊的部件，再選右邊。' : hint}</p>}
    <div className="cn-actions">
      {checked && correct ? <button className="pilot-primary" onClick={() => {
        choose([])
        next((index + 1) % series.length)
      }}>{index + 1 < series.length ? '下一題' : '再練一次'}</button> :
        <button className="pilot-primary" disabled={!ready} onClick={() => setChecked(true)}>核對</button>}
      <button disabled={!value.length} onClick={() => choose(value.slice(0, -1))}>取回一塊</button>
      {!!value.length && <button onClick={() => choose([])}>重排</button>}
    </div>
    <PracticeNote />
  </section>
}

function SourceOptions({ task, oral = false }: { task: Lesson; oral?: boolean }) {
  const [expanded, setExpanded] = useState(false)
  return <>
    <div className="cn-actions">
      {!expanded && <Listen text={oral ? task.lines[0] : task.lines.join('\n')} label={oral ? '聽口信' : '粵語朗讀全文'} />}
      <button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? '收起全文' : '全文與朗讀設定'}
      </button>
    </div>
    {expanded && <ChinesePassage lines={task.lines} notes={task.notes} />}
  </>
}

export function ChineseWords({ task, children, busy, start }: Props) {
  const current = Math.min(task.version, 1)
  const [practice, setPractice] = useState<number | undefined>(start)
  const [index, setIndex] = useState(0)
  const [pieces, setPieces] = useState<string[]>([])
  const mode = practice ?? current
  return <div className="cn-activity cn-words">
    <h2>字詞</h2>
    <p className="cn-meta">{practice === undefined ? '同步題組 · 核對後才會儲存。' : '私人自練 · 不會同步。'}</p>
    <Modes labels={['換部首', '一字兩義', '部件砌字']} value={mode}
      change={id => setPractice(id === current && task.version < 2 ? undefined : id)} busy={busy} />
    {practice === undefined ? <>
      <h3 className="cn-example">{task.lines[current]}</h3>
      {current === 1 && <p>{task.lines[2]}</p>}
      <SourceOptions task={task} />
      {children}
      <button disabled={busy} onClick={() => setPractice(current)}>同類自練</button>
    </> : <>
      {practice === 2 ? <Assemble parts index={index} value={pieces} update={setPieces} next={setIndex} />
        : <QuizRound key={practice} items={practice === 0 ? radicals : meanings} kind={practice === 0 ? '辨形' : '辨義'} />}
      <button onClick={() => setPractice(undefined)}>回到《{task.title}》題組</button>
    </>}
  </div>
}

export function OralCheck({ text }: { text: string }) {
  const [checked, setChecked] = useState('')
  const matches = Object.entries(spoken).filter(([word]) => text.includes(word))
  return <>
    <button type="button" disabled={!text.trim()} onClick={() => setChecked(text)}>檢查口語詞</button>
    {checked && checked === text && <div role="status" className="cn-feedback">
      <p>{matches.length ? '試讀以下寫法，再按句意決定是否修改。' : '沒有找到詞表中的口語詞。請再讀一次，自己檢查句意。'}</p>
      {matches.map(([word, alternative]) => <p key={word}>{word} → {alternative}</p>)}
    </div>}
  </>
}

export const blankDrafts = { journal: '', oral: '', order: [] as string[], sentence: 0, saved: '', step: -1 }

type WritingProps = Props & { drafts: typeof blankDrafts; change: (patch: Partial<typeof blankDrafts>) => void }

function WriteDraft({ journal, text, update }: { journal: boolean; text: string; update: (text: string) => void }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const [example, setExample] = useState(false)
  const [preview, setPreview] = useState(false)
  const starters = ['那天，雨……', '我看見……', '我覺得……，因為……']
  function insert(starter: string) {
    const box = field.current!
    const words = starter.replaceAll('……', '')
    const start = box.selectionStart
    const updated = text.slice(0, start) + words + text.slice(box.selectionEnd)
    if (updated.length > 500) return
    update(updated)
    box.focus()
    const caret = start + starter.indexOf('……')
    requestAnimationFrame(() => box.setSelectionRange(caret, caret))
  }
  if (journal && preview) return <section className="cn-work">
    <h3>周記 · 雨天</h3>
    <p className="cn-answer">{text}</p>
    <p className="cn-meta">這是私人預覽，離開中文科後草稿會清除。</p>
    <button onClick={() => setPreview(false)}>繼續修改</button>
  </section>
  return <section className="cn-stack">
    <h3>{journal ? '周記 · 雨天' : '試寫另一句'}</h3>
    {journal ? <>
      <p>想像一個下雨天，先說說見聞，再寫下來。試寫 80 字，可以按句首開始。</p>
      <div className="cn-actions">{starters.map(starter =>
        <button key={starter} onClick={() => insert(starter)}>{starter}</button>)}</div>
    </> : <>
      <p lang="yue-Hant" className="cn-example">佢哋聽日一齊去圖書館睇書。</p>
      <Listen text="佢哋聽日一齊去圖書館睇書。" label="聽口語" />
      <p>試着用書面語表達同一個意思。</p>
    </>}
    <textarea aria-label={journal ? '周記草稿' : '書面語改寫'} ref={field} rows={journal ? 7 : 3}
      maxLength={500} value={text} autoComplete="off" spellCheck={false} onChange={event => update(event.target.value)} />
    <p className="cn-meta">{Array.from(text.replace(/\s/g, '')).length} 字 · 最多 500 字。只寫虛構資料，離開中文科後草稿會清除。</p>
    <div className="cn-actions">
      <OralCheck text={text} />
      {journal && <button className="pilot-primary" disabled={!text.trim()} onClick={() => setPreview(true)}>預覽周記</button>}
      {!journal && <button aria-pressed={example} onClick={() => setExample(!example)}>對照例句</button>}
    </div>
    {example && <p>他們明天一起去圖書館看書。</p>}
    <p className="cn-meta">私人自練 · 不會傳送給老師，也不會自動評分。</p>
  </section>
}

export function ChineseWriting({ task, children, busy, start = 0, drafts, change }: WritingProps) {
  const [mode, setMode] = useState(start)
  const [rewrite, setRewrite] = useState(false)
  return <div className="cn-activity">
    <h2>寫作</h2>
    <p className="cn-meta">口語變書面語可儲存到題組。句子鐵路只供自練，周記草稿只在本次練習保留。</p>
    <Modes labels={['口語變書面語', '句子鐵路', '周記']} value={mode} busy={busy}
      change={id => { setMode(id); setRewrite(false) }} />
    {mode === 0 && <>
      {!rewrite ? <>
        <p className="cn-example" lang="yue-Hant">{task.lines[0]}</p>
        <SourceOptions task={task} oral />
        <p>{task.lines[1]}</p>
        {children}
        <button disabled={busy} onClick={() => setRewrite(true)}>試寫另一句</button>
      </> : <>
        <WriteDraft journal={false} text={drafts.oral} update={oral => change({ oral })} />
        <button onClick={() => setRewrite(false)}>回到《{task.title}》題組</button>
      </>}
    </>}
    {mode === 1 && <Assemble parts={false} index={drafts.sentence} value={drafts.order}
      update={order => change({ order })} next={sentence => change({ sentence })} />}
    {mode === 2 && <>
      <p className="cn-temporary">臨時周記 · 不會同步。離開中文科或重新整理後草稿會清除。</p>
      <WriteDraft journal text={drafts.journal} update={journal => change({ journal })} />
    </>}
  </div>
}
