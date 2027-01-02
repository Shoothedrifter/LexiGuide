import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { GameStep } from '../../lib/game-catalog'
import type { Translate } from './GameWall'
import { Bay, Customer, GearArt, Gull, PositionPicture, Skyline, Tram } from './GameIllustrations'
import { GameCatch } from './GameCatch'
import { Listen } from './GameHarbour'

export const scenes: Record<string, [string, string]> = {
  meaning: ['Night Market','夜市選義'], missed: ['Fog Night','霧夜辨詞'], spelling: ['Shark Bay','鯊魚灣'],
  syllables: ['Harbour Catch','港灣接音節'], formation: ['Sign Workshop','招牌工房'],
  speech: ['Container Port','貨櫃碼頭'], order: ['Tram Line','電車排句'], prepositions: ['Where Is the Cat?','小貓在哪裏？'],
  evidence: ['Case Files','案件檔案'], notice: ['The Last Ferry','末班渡輪'], clues: ['Clue Maker','謎語工房'],
}
const tools = {
  lantern: ['Lantern', '燈籠', 'Ask for the first letter of the word.', '需要時提示首個字母。'],
  umbrella: ['Umbrella', '雨傘', 'Try again after your first miss.', '第一次答錯時，可以再試一次。'],
  bell: ['Ferry bell', '渡輪鐘', 'Double the lights for the last correct answer.', '最後一題答對，燈光加倍。'],
} as const
export type Gear = keyof typeof tools | 'none'

export function ToolMenu({ t, pick, leave }: { t: Translate; pick: (gear: Gear) => void; leave: () => void }) {
  return <section className="game-flow game-entry">
    <button onClick={leave}>{t('All games','所有練習')}</button>
    <div className="game-guide">
      <Gull/>
      <div className="game-flow">
        <h2>{t('Give each customer the right word.', '為每位客人找出合適的單詞。')}</h2>
        <p>{t('Take one thing with you. Tools and lights last until you leave.', '選一件道具。道具和燈光只在本輪有效。')}</p>
      </div>
    </div>
    <div className="game-options game-tools">
      {(Object.keys(tools) as (keyof typeof tools)[]).map(id => {
        const [en,zh,help,tip] = tools[id]
        return <button key={id} aria-label={t(en,zh)} onClick={() => pick(id)}>
          <GearArt gear={id}/><strong>{t(en,zh)}</strong><span>{t(help,tip)}</span>
        </button>
      })}
    </div>
    <button onClick={() => pick('none')}>{t('Go with nothing', '不用道具')}</button>
  </section>
}

type SceneProps = {
  id: string; index: number; t: Translate; step: GameStep; source: ReactNode; busy: boolean
  answer: string; setAnswer: (answer: string) => void
}

function Fog({ t, busy, step, source, answer, setAnswer, children, index }: SceneProps & { children: ReactNode }) {
  const [brave, challenge] = useState(!!answer && !step.options?.includes(answer))
  const first = step.answer[0]
  const prefix = step.answer.length > 1 ? first : ''
  return <div className="game-flow">
    <div className="game-fog"><Skyline lights={index * 5} fog/><Gull /></div>
    <progress max={2} value={index} aria-label={t('Steps through the fog','已通過的關卡')}/>
    {source}
    <div className="game-options game-breath">
      {[false,true].map(hard => {
        const title = hard ? t('Brave breath','勇敢吹氣') : t('Safe breath','輕輕吹氣')
        return <button key={title} aria-label={title} aria-pressed={hard === brave} disabled={busy}
          onClick={() => { if (brave !== hard) { challenge(hard); setAnswer('') } }}>
          {title}<span>{hard ? t('Fill in the missing letters.', '補上缺少的字母。') : t('Choose from three words.', '從三個單詞中選擇。')}</span>
        </button>
      })}
    </div>
    {brave ? <label>{t('Missing letters','缺少的字母')}
      <span className="game-row"><b aria-hidden="true">{prefix}</b>
        <input lang="en" autoComplete="off" autoCorrect="off" spellCheck={false} disabled={busy} autoCapitalize="none"
          maxLength={300 - prefix.length} value={answer.slice(prefix.length)}
          onChange={event => setAnswer(event.target.value ? prefix + event.target.value : '')}/></span>
    </label> : children}
  </div>
}

function Arrangement({ step, source, id, answer, setAnswer, busy, t }: SceneProps) {
  const pieces = answer ? answer.split('|') : []
  const remaining = [...step.options!]
  for (const piece of pieces) {
    const i = remaining.indexOf(piece)
    if (i >= 0) remaining.splice(i,1)
  }
  const choices = [...new Set(remaining)]
  const append = (piece: string) => setAnswer([...pieces,piece].join('|'))
  const tram = id === 'order'
  const catching = id === 'syllables'
  const [current, select] = useState(0)
  const selected = Math.max(0,Math.min(current,pieces.length - 1))
  const move = (amount: number) => {
    const next = [...pieces]
    next.splice(selected + amount,0,...next.splice(selected,1))
    setAnswer(next.join('|'))
    select(selected + amount)
  }
  return <div className="game-flow">
    {tram && <div className="game-track" aria-hidden="true">
      {['Shau Kei Wan','North Point','Central','Kennedy Town'].map((stop,i) => <div key={stop}>
        {i === pieces.length && <Tram/>}{stop}
      </div>)}
    </div>}
    {source}
    <div className={'game-assembled' + (tram ? ' game-carriages' : '')} aria-live="polite" lang="en">
      {pieces.map((piece,i) => <button key={i} disabled={busy}
        aria-label={t('Piece ','第 ') + (i+1) + ' · ' + piece} aria-pressed={selected === i} onClick={() => select(i)}>{piece}</button>)}
      {remaining.map((_,i) => <span key={i}>…</span>)}
    </div>
    {catching && choices.length ? <GameCatch letters={choices} disabled={busy} take={append} t={t}/> :
      <div className="game-row">
        {choices.map(piece => <button key={piece} lang="en" disabled={busy} onClick={() => append(piece)}>{piece}</button>)}
      </div>}
    <div className="game-row">
      <button disabled={busy || !pieces.length} onClick={() => setAnswer(pieces.slice(0,-1).join('|'))}>{t('Undo','復原')}</button>
      {pieces.length > 1 && <>
        <button disabled={busy || !selected} onClick={() => move(-1)}>{t('Move left','向左移')}</button>
        <button disabled={busy || selected === pieces.length - 1} onClick={() => move(1)}>{t('Move right','向右移')}</button>
      </>}
    </div>
  </div>
}

function Spelling({ source, step, index, t, answer, setAnswer, busy }: SceneProps) {
  const [peek, show] = useState(false)
  const [catching, play] = useState(false)
  const letters = [...new Set(step.answer)].sort()
  const ready = answer.length >= step.answer.length
  return <div className={catching ? 'game-flow game-catching' : 'game-flow'}>
    <div className="game-row">
      <button aria-pressed={!catching} onClick={() => play(false)}>{t('Shark Bay','鯊魚灣')}</button>
      <button aria-pressed={catching} onClick={() => play(true)}>{t('Catch letters','接字母')}</button>
    </div>
    <div className={catching ? 'game-flow' : 'game-split game-shark'}>
      {!catching && <Bay expanded index={index} typed={answer.length}/>}
      <div className={catching ? 'game-flow game-catch-question' : 'game-panel game-flow'}>
        {source}
        <div className="game-row">
          <Listen text={step.answer} t={t}/>
          <button aria-pressed={peek} onClick={() => show(!peek)}>{t('Peek','偷看')}</button>
          {peek && <strong lang="en">{step.answer}</strong>}
        </div>
        <label>{t('Your answer', '你的答案')}
          <input autoComplete="off" autoCorrect="off" spellCheck={false} autoCapitalize="none" lang="en"
            value={answer} maxLength={300} disabled={busy} onChange={event => setAnswer(event.target.value)}/></label>
      </div>
    </div>
    {catching ? <>
      <GameCatch letters={letters} t={t} take={letter => setAnswer(answer + letter)} disabled={busy || ready}/>
      <button disabled={busy || !answer} onClick={() => setAnswer(answer.slice(0,-1))}>{t('Undo','復原')}</button>
    </> : <p>{t('Each letter helps the fish swim on. No clock.', '每個字母都幫小魚往前游。不限時。')}</p>}
  </div>
}

export function GameScene(props: SceneProps) {
  const { id, index, step, source, answer, setAnswer, busy, t } = props
  const pinned = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (answer) pinned.current?.scrollIntoView({ block: 'nearest' })
  }, [answer])
  if (step.kind === 'arrange') return <Arrangement {...props}/>
  if (step.kind === 'spell') return <Spelling {...props}/>
  const options = <div className="game-options">
    {step.options?.map(option => <button lang="en" disabled={busy} key={option}
      aria-pressed={answer === option} onClick={() => setAnswer(option)}>{option}</button>)}
  </div>
  switch (id) {
    case 'meaning': return <div className="game-market">
      <div><Customer second={!!index}/><div className="game-flow">
        <strong lang="en">{index ? 'Sam' : 'Auntie May'}</strong>{source}
      </div></div>
      {options}
    </div>
    case 'missed': return <Fog {...props}>{options}</Fog>
    case 'speech': return <>
      {source}
      <div className="game-port">
        <strong lang="en" aria-live="polite">{answer ? 'watch → ' + answer : 'watch'}</strong>
        {options}
      </div>
    </>
    case 'prepositions': return <>
      <PositionPicture cups={!!index}/>
      {source}
      {answer && <p className="game-strip" lang="en" aria-live="polite">{step.prompt.replace('____',answer)}</p>}
      {options}
    </>
    case 'evidence': return <div className="game-split game-case">
      <div className="game-paper game-flow">{source}{options}</div>
      <section className="game-flow" aria-label={t('Evidence board','證據板')}>
        <h2>{t('Evidence board','證據板')}</h2>
        {answer ? <>
          <p ref={pinned} lang="en" className="game-pinned" aria-live="polite">{answer}</p>
          <button disabled={busy} onClick={() => setAnswer('')}>{t('Unpin','移除證據')}</button>
        </> : <p>{t('Choose one sentence to pin it here.', '選一句貼到證據板上。')}</p>}
      </section>
    </div>
    case 'notice': return <div className="game-split game-club">
      <div className="game-notice game-flow">{source}</div>{options}
    </div>
    default: return <div className="game-writer game-flow">
      {source}
      <p>{t('Write at least three words. Leave out the secret word and personal details.', '最少寫三個英文單詞，不要寫出謎底或個人資料。')}</p>
      <label>{t('Your answer', '你的答案')}
        <input lang="en" type="text" spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="none"
          maxLength={300} disabled={busy} value={answer} onChange={event => setAnswer(event.target.value)}/></label>
    </div>
  }
}
