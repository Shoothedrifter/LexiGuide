import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocale } from '../../lib/locale'
import { backTo } from '../../lib/student-navigation'
import { layoutPreset, type TextStyle } from '../../lib/text-style'
import './layout-trial.css'

// These short, original texts are for comparing presentation only. No answers
// or reading times are persisted or passed into the school's assessment API.
const samples = [
  {
    text: 'Before the rain started, May saw a box of books outside the library. She carried it under the wide roof by the door. Ten minutes later the path was wet, but every page was still dry. A boy chose a book about boats and sat down to read.',
    ask: 'Why did May move the box?',
    choices: ['To make room for a boat', 'To keep the books dry', 'To return a library card'], answer: 1,
    layout: layoutPreset('standard'),
  },
  {
    text: 'On the first day of the music club, two new students went to the wrong room. The next morning, Tim drew a bright arrow on a piece of card. He put it near the stairs. By noon, every new member had found the hall without asking for help.',
    ask: 'Why did Tim put up the arrow?',
    choices: ['To help newcomers find the hall', 'To mark a broken stair', 'To change the meeting time'], answer: 0,
    layout: layoutPreset('short-lines'),
  },
  {
    text: 'At lunchtime, the sand in the little park was too hot for bare feet. The park team opened a large shade above the sand before the sun came up the next day. At noon, the children could play there again, even though the sky was clear and bright.',
    ask: 'Why did the team open the shade early?',
    choices: ['To keep the birds away', 'To cover the swings', 'To keep the sand cool'], answer: 2,
    layout: { ...layoutPreset('spaced'), lineWidth: 34 },
  },
]
type Stage = 'intro' | 'ready' | 'text' | 'question' | 'feel' | 'result'
type Reading = { understood: boolean; speed: number | null; feel: number }
type Props = { style: TextStyle; apply: (patch: Partial<TextStyle>) => void }

export function LayoutTrial({ style, apply }: Props) {
  const { t } = useLocale()
  const [stage, change] = useState<Stage>('intro')
  const [records, setRecords] = useState<Reading[]>([])
  const [choice, choose] = useState<number>()
  const [speed, setSpeed] = useState<number | null>(null)
  const start = useRef<number | null>(null)
  const main = useRef<HTMLElement>(null)
  const step = records.length
  const sample = samples[step]
  const labels = [t('Longer lines', '長行'), t('Shorter lines', '短行'), t('Shorter lines, more space', '短行、較寬間距')]
  const feelings = [t('Easy', '輕鬆'), t('OK', '還好'), t('Tiring', '吃力')]
  const headings = [t('Layout', '排版'), t('Understood', '理解'), t('Words / minute', '每分鐘詞數'), t('Felt', '感受')]
  const back = () => backTo('#me/settings')
  // The controls outside the trial can still change text size. A mixed-size
  // comparison or a background tab cannot provide a meaningful time.
  const [initial, setInitial] = useState(style)
  const [interrupted, interrupt] = useState(false)
  useEffect(() => {
    if (stage === 'intro' || stage === 'result') return
    const hidden = () => { if (document.hidden && stage === 'text') interrupt(true) }
    if (style.fontSize !== initial.fontSize || style.fontFamily !== initial.fontFamily || style.fontWeight !== initial.fontWeight) interrupt(true)
    document.addEventListener('visibilitychange', hidden)
    return () => document.removeEventListener('visibilitychange', hidden)
  }, [initial, style, stage])
  useLayoutEffect(() => {
    if (stage === 'text') start.current = performance.now()
    const heading = main.current?.querySelector('h1')
    heading?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [stage])
  function restart() {
    setRecords([])
    setInitial(style)
    interrupt(false)
    change('ready')
  }
  function finish() {
    if (start.current == null) return
    const elapsed = performance.now() - start.current
    start.current = null
    setSpeed(elapsed > 0 ? Math.round(sample.text.split(' ').length * 60000 / elapsed) : null)
    change('question')
  }
  function record(feel: number) {
    setRecords([...records, { understood: choice === sample.answer, speed, feel }])
    choose(undefined)
    change(step + 1 === samples.length ? 'result' : 'ready')
  }
  const tooFast = records.some(r => !r.speed || r.speed > 500)
  const easy = records.filter(r => r.understood && r.feel === 0)
  // Reading speed alone never selects a layout. Abstain if there is a tie.
  const best = !interrupted && !tooFast && easy.length === 1 && records.filter(r => r.understood).length >= 2
    ? records.indexOf(easy[0]) : -1
  const result = interrupted ? t('The comparison was interrupted', '比較過程受到中斷')
    : tooFast ? t('That was too fast to compare', '試讀時間太短，未能比較')
    : best < 0 ? t('No clear preference yet', '暫時未有明顯偏好')
    : [t('Try longer lines', '試用長行'), t('Try shorter lines', '試用短行'), t('Try short lines with more space', '試用寬間距短行')][best]
  return <main ref={main} className="student-home layout-trial">
    {stage === 'intro' ? <>
      <button className="fit-back" onClick={back}>← {t('Back', '返回')}</button>
      <h1 tabIndex={-1}>{t('Find your best layout', '找出適合你的排版')}</h1>
      <p>{t('You’ll read three short texts. After each one, answer a question and tell us how the page felt.',
        '試讀三篇短文。每篇讀完後，回答一條問題，再選出閱讀時的感受。')}</p>
      <div className="fit-samples">{labels.map((label, i) =>
        <figure key={i}><div aria-hidden="true">{[0, 1, 2, 3, 4].map(n => <i key={n} />)}</div><figcaption>{label}</figcaption></figure>)}</div>
      <div className="fit-actions"><button className="fit-primary" onClick={restart}>{t('Start', '開始')}</button>
        <span>{t('Current line limit', '目前行長上限')} · {style.lineWidth} ch</span></div>
      <details><summary>{t('What changes during the trial?', '試讀時會改變甚麼？')}</summary>
        <p>{t('Only the line length and spacing change. Your settings stay the same until you choose to apply a layout. Closing this page clears the trial.',
          '只改變行長和間距。確認套用前會保留原有設定，關閉頁面會清除試讀紀錄。')}</p></details>
    </> : stage === 'result' ? <>
      <h1 tabIndex={-1}>{result}</h1>
      <p>{best >= 0 ? t('You found this layout easy and understood the passage.', '你覺得這種排版讀得輕鬆，也理解了短文。')
        : t('Keep your settings or try again at your own pace.', '保留原有設定，或按自己的步調再試一次。')}</p>
      <table><thead><tr>{headings.map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{records.map((r, i) => <tr key={i}><th scope="row">{labels[i]}</th>
          <td data-label={headings[1]}>{r.understood ? t('Yes', '是') : t('Not yet', '未能理解')}</td>
          <td data-label={headings[2]}>{!interrupted && r.speed && r.speed <= 500 ? r.speed : '—'}</td><td data-label={headings[3]}>{feelings[r.feel]}</td></tr>)}</tbody></table>
      <div className="fit-actions">
        {best >= 0 && <button className="fit-primary" onClick={() => { apply(samples[best].layout); back() }}>{t('Apply this layout', '套用這個排版')}</button>}
        <button className={best < 0 ? 'fit-primary' : undefined} onClick={back}>{t('Keep what I have', '保留目前設定')}</button>
        <button onClick={restart}>{t('Test again', '再試一次')}</button>
      </div>
      <p>{t('Different stories may feel different. This is a guide to comfort, not a grade. You can also choose a layout in Settings.',
        '不同文章的閱讀感受可能不同。試讀只用來了解舒適度，不會計分。你也可以在設定中自行選擇排版。')}</p>
    </> : <>
      {stage === 'ready' && <>
        <div className="fit-steps" aria-hidden="true">{samples.map((_, i) => <i key={i} data-done={i < step} />)}</div>
        <h1 tabIndex={-1}>{t('Text ' + (step + 1) + ' of 3', '第 ' + (step + 1) + ' 篇，共 3 篇')}</h1>
        <p>{t('Read at your normal speed. Take your time and tap when you finish.', '按平常速度閱讀，讀完再按下方按鈕。')}</p>
        <button className="fit-primary" onClick={() => change('text')}>{t('Show the text', '顯示文章')}</button>
      </>}
      {stage === 'text' && <>
        <h1 className="fit-hidden" tabIndex={-1}>{t('Read the text', '閱讀短文')}</h1>
        <div className="fit-page"><p lang="en" style={{ maxWidth: sample.layout.lineWidth + 'ch', lineHeight: sample.layout.lineHeight,
          letterSpacing: sample.layout.letterSpacing + 'em' }}>{sample.text}</p></div>
        <button className="fit-primary" onClick={finish}>{t('I finished reading', '我讀完了')}</button>
      </>}
      {stage === 'question' && <div className="fit-question" lang="en">
        <h1 tabIndex={-1}>{sample.ask}</h1>
        {sample.choices.map((answer, i) => <button key={answer} onClick={() => { choose(i); change('feel') }}>{answer}</button>)}
      </div>}
      {stage === 'feel' && <>
        <h1 tabIndex={-1}>{t('How did that page feel?', '這一頁讀起來感覺如何？')}</h1>
        <p>{t('Think about the layout and spacing.', '想想文字的排版和間距。')}</p>
        <div className="fit-actions">{feelings.map((label, i) => <button key={label} onClick={() => record(i)}>{label}</button>)}</div>
      </>}
      <button className="fit-back" onClick={back}>{t('Stop and go back', '停止並返回')}</button>
    </>}
  </main>
}
