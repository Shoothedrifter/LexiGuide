import { useEffect, useRef, useState } from 'react'
import type { Lang } from '../EvidenceReading/reading-api'
import { games, stepsFor, type Game, type GameStep, type MissedWord } from '../../lib/game-catalog'
import { Artwork, captions, designs, GameWall, useGameData, type Pin, type Translate } from './GameWall'
import { NavIcon } from '../Layout/RoleLayout'
import { HarbourFerry } from './PracticeArt'
import { GameHarbour, Listen } from './GameHarbour'
import { Bay, PositionPicture } from './GameIllustrations'
import { ClueMenu, CluePreview, FerryRoute } from './GamePuzzles'
import { GameScene, ToolMenu, scenes, type Gear } from './GameScenes'
import './game-library.css'
import './game-scenes.css'

const goals = [
  { title: ['Word meanings', '理解詞義'], icon: 'Words', ids: ['meaning', 'missed'] },
  { title: ['Spelling and word building', '拼寫與構詞'], icon: 'Write', ids: ['spelling', 'syllables', 'formation'] },
  { title: ['Sentences', '句子結構'], icon: 'Work', ids: ['speech', 'order', 'prepositions'] },
  { title: ['Reading for clues', '閱讀與線索'], icon: 'Read', ids: ['evidence', 'notice', 'clues'] },
] as const

function challengeType(game: Game, t: Translate) {
  switch (game.steps[0].kind) {
    case 'choose': return t('Choose from three', '三選一')
    case 'arrange': return t('Arrange the pieces', '排列組合')
    case 'spell': return t('Type the full word', '拼寫完整單詞')
    case 'clue': return t('Write your own clues', '自行撰寫線索')
  }
}

const rewards = {
  try: ['Gave it a go', '主動嘗試'], reread: ['Read again', '重讀線索'],
  explain: ['Explained a choice', '解釋想法'], finish: ['Finished both steps', '完成兩步'],
} as const
const themes = { grove: ['Grove', '樹林'], tide: ['Tide', '海潮'], dusk: ['Dusk', '黃昏'] } as const
type Answer = { answer: string; reread: boolean; explanation: string }
type Run = {
  activityId: string; contentVersion: string; revision: number; progress: number; completed: boolean
  answers: Answer[]; draft: Answer | null; rewards: (keyof typeof rewards)[]; source?: MissedWord
}
type Library = {
  userId: string; wallEnabled: boolean; runs: Run[]; missed: MissedWord[]; showcase: Pin[]; theme: keyof typeof themes
}
type Props = { lang: Lang; userId: string; role: 'student' | 'teacher' | 'guardian' }
type Controls = { busy: boolean; save: (data: object) => Promise<boolean>; t: Translate }
const blank: Answer = { answer: '', reread: false, explanation: '' }

function Feedback({ step, item, t }: { step: GameStep; item: Answer; t: Translate }) {
  const correct = item.answer.toLowerCase() === step.answer.toLowerCase()
  return <article className="game-feedback game-flow">
    <h3>{t('Feedback', '回饋')}</h3>
    <strong className="game-verdict">{step.kind === 'clue' ? t('Read your clue as a guesser', '試從猜謎者的角度重讀') :
      correct ? t('That fits.', '答對了。') : t('Look at the clue again.', '再看看線索。')}</strong>
    <p lang="en">{step.feedback}</p>
    <p lang="en">{step.source}</p>
    <p lang="en">{step.prompt}</p>
    <p><strong>{t('Your answer', '你的答案')}</strong> · <span lang="en">{item.answer.replaceAll('|', ' ')}</span></p>
    {item.explanation && <p>{item.explanation}</p>}
  </article>
}

function Challenge({ id, step, index, initial, busy, t, submit, gear, shield, spend, leave, replay = false }: {
  id: string; step: GameStep; index: number; initial: Answer; busy: boolean; t: Translate; replay?: boolean
  gear: Gear; shield: boolean; spend: () => void; leave: () => void
  submit: (item: Answer, check: boolean) => void
}) {
  const [item, edit] = useState(initial)
  const [hint, reveal] = useState(false)
  const [retry, warn] = useState(false)
  const [sideTrip, travel] = useState(false)
  const [preview, tryPuzzle] = useState(false)
  const reading = useRef<HTMLParagraphElement>(null)
  const setAnswer = (answer: string) => { edit({ ...item, answer }); warn(false) }
  const clueReady = item.answer.trim().split(/\s+/).length >= 3 && !item.answer.toLowerCase().includes(step.answer)
  const ready = item.answer.trim() && (step.kind !== 'arrange' || item.answer.split('|').length === step.options?.length)
    && (step.kind !== 'clue' || clueReady)
  const check = () => {
    if (gear === 'umbrella' && shield && item.answer !== step.answer) {
      spend()
      warn(true)
    } else submit(item, true)
  }
  const source = <>
    <p ref={reading} tabIndex={-1} lang="en" className={'game-source' + (item.reread ? ' game-reread' : '')}>{step.source}</p>
    <h2 lang="en">{step.prompt}</h2>
  </>
  if (preview) return <CluePreview step={step} text={item.answer} t={t} back={() => tryPuzzle(false)}/>
  return <section className="game-flow game-challenge">
    {id === 'notice' && <div className="game-row">
      <button aria-pressed={!sideTrip} onClick={() => travel(false)}>{t('Club notices','社團通告')}</button>
      <button aria-pressed={sideTrip} onClick={() => travel(true)}>{t('Ferry route','渡輪路線')}</button>
    </div>}
    {sideTrip ? <FerryRoute t={t}/> : <>
      <div className="game-row game-strip">
        <p className="game-kicker">{t('Step ' + (index + 1) + ' of 2', '第 ' + (index + 1) + ' 步，共 2 步')}</p>
        <button disabled={busy} aria-pressed={item.reread} onClick={() => {
          edit({ ...item, reread: true })
          reading.current?.focus()
        }}>{t('Read again', '重讀線索')}</button>
        {id !== 'spelling' && <Listen text={step.source} t={t}/>}
        {gear === 'lantern' && <button aria-pressed={hint} onClick={() => reveal(!hint)}>{t('Show a hint','提示')}</button>}
        {hint && <span role="status">{t('The first letter is ' + step.answer[0] + '.', '第一個字母是 ' + step.answer[0] + '。')}</span>}
        {gear === 'umbrella' && <span>{shield ? t('Umbrella ready','雨傘可用') : t('Umbrella used','已用雨傘')}</span>}
        {gear === 'bell' && <span>{t('Double lights on the last step','最後一步雙倍燈光')}</span>}
      </div>
      <GameScene {...{ id, index, step, source, t, busy, setAnswer }} answer={item.answer}/>
      {step.kind === 'clue' && <button disabled={busy || !ready} onClick={() => tryPuzzle(true)}>{t('Try my puzzle','試玩謎題')}</button>}
      {retry && <p className="game-strip" role="status">{t('Try another word before you check.', '核對前，再試試另一個詞。')}</p>}
      <label>{t('Explain your thinking (optional, private)', '解釋你的想法（選填，私人）')}
        <input disabled={busy} autoComplete="off" maxLength={300} value={item.explanation}
          onChange={event => edit({ ...item, explanation: event.target.value })} /></label>
      <div className="game-row">
        <button className="game-primary" disabled={busy || !ready} onClick={check}>{t('Check answer', '核對答案')}</button>
        <button disabled={busy} onClick={() => submit(item, false)}>
          {replay ? t('Back to saved work', '返回練習記錄') : t('Pause and return', '暫停並返回')}</button>
        {!replay && <button disabled={busy} onClick={leave}>{t('Leave without saving','離開並放棄本次修改')}</button>}
      </div>
    </>}
  </section>
}

function PinMaker({ run, pins, busy, save, t }: Controls & { run: Run; pins: Pin[] }) {
  const [design, choose] = useState<Pin['design']>('kite')
  const [caption, write] = useState<Pin['caption']>('curious')
  const { activityId, contentVersion } = run
  if (pins.some(p => p.activityId === activityId && p.contentVersion === contentVersion)) {
    return <p role="status">{t('In your private showcase.', '已加入私人精選。')}</p>
  }
  if (pins.length >= 4) return <p>{t('Remove a card before adding another.', '先移除一張卡片才可再加入。')}</p>
  return <section className="game-panel game-flow">
    <h2>{t('Design a private card', '設計私人卡片')}</h2>
    <Artwork art={{ design, caption }} t={t} />
    <div className="game-row">
      <label>{t('Picture', '圖案')}<select value={design} onChange={event => choose(event.target.value as Pin['design'])}>
        {Object.entries(designs).map(([key, label]) => <option key={key} value={key}>{t(label[0], label[1])}</option>)}
      </select></label>
      <label>{t('Phrase', '短語')}<select value={caption} onChange={event => write(event.target.value as Pin['caption'])}>
        {Object.entries(captions).map(([key, label]) => <option key={key} value={key}>{t(label[0], label[1])}</option>)}
      </select></label>
    </div>
    <button disabled={busy} onClick={() => void save({ action: 'pin', activityId, contentVersion, design, caption })}>
      {t('Add to my showcase', '加入我的精選')}</button>
  </section>
}

function Round({ game, card, run, pins, leave, ...controls }: Controls & {
  game: Game; card?: MissedWord; run?: Run; pins: Pin[]; leave: () => void
}) {
  const { t, save, busy } = controls
  const [feedback, show] = useState(false)
  const [replay, setReplay] = useState<Answer[]>()
  const [gear, equip] = useState<Gear>('none')
  const [shield, protect] = useState(true)
  const [intro, welcome] = useState(!run && ['meaning', 'clues'].includes(game.id))
  const steps = stepsFor(game, card)
  const scene = { id: game.id, gear, shield, spend: () => protect(false), leave }
  const plays = replay ?? run?.answers ?? []
  const lights = plays.reduce((sum, entry, i) => sum + (steps[i].answer === entry.answer ? (i === 1 && gear === 'bell' ? 2 : 1) : 0), 0)
  const index = replay?.length ?? run?.progress ?? 0
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
    heading.current?.scrollIntoView({ block: 'start' })
  }, [index, feedback, intro])
  const submit = async (item: Answer, check: boolean) => {
    if (replay) {
      setReplay(check ? [...replay, item] : undefined)
      show(check)
      return
    }
    if (await save({ ...item, action: check ? 'check' : 'pause', activityId: game.id,
      contentVersion: card?.contentVersion ?? '1', expectedRevision: run?.revision ?? 0 })) {
      if (!check) leave()
      else show(true)
    }
  }
  return <div className="game-flow game-round">
    <header className="game-round-title">
      <h1 tabIndex={-1} ref={heading}>{t(...scenes[game.id])}</h1>
      {game.id === 'meaning' && !intro && (replay || feedback || !run?.completed) &&
        <strong>{lights} {t('round lights', '本輪燈光')}</strong>}
    </header>
    {intro ? (game.id === 'meaning'
      ? <ToolMenu t={t} leave={leave} pick={tool => { equip(tool); welcome(false) }}/>
      : <ClueMenu t={t} leave={leave} write={() => welcome(false)}/>) : replay ? <>
      <p>{t('This extra round stays on this screen. Your saved work and marks stay the same.',
        '加練只在這個畫面顯示，原有練習記錄和印記會保留。')}</p>
      {feedback ? <>
        {index === 2 && <h2>{t('Practice round complete', '完成加練')}</h2>}
        <Feedback step={steps[index - 1]} item={replay[index - 1]} t={t} />
        {index === 1 && <button onClick={() => show(false)}>{t('Next step', '下一步')}</button>}
        <button onClick={() => setReplay(undefined)}>{t('Back to saved work', '返回練習記錄')}</button>
      </> : <Challenge {...scene} step={steps[index]} index={index} initial={blank} busy={false} t={t} submit={submit} replay />}
    </> : run?.completed ? <>
      <h2>{t('Activity complete', '練習完成')}</h2>
      <p>{t('Your process marks', '你的學習印記')}</p>
      <ul className="game-row game-marks">{run.rewards.map(key => <li key={key}>{t(rewards[key][0], rewards[key][1])}</li>)}</ul>
      <div className="game-row">
        <button disabled={busy} onClick={leave}>{t('All games', '所有練習')}</button>
        <button disabled={busy} onClick={() => {
          setReplay([]); show(false); protect(true); welcome(['meaning','clues'].includes(game.id))
        }}>{t('Practise again', '再練一次')}</button>
      </div>
      {run.answers.map((answer, i) => <Feedback key={i} item={answer} step={steps[i]} t={t} />)}
      <PinMaker run={run} pins={pins} {...controls} />
    </> : feedback && run?.answers.length ? <>
      <Feedback step={steps[0]} item={run.answers[0]} t={t} />
      <div className="game-row">
        <button className="game-primary" onClick={() => show(false)}>{t('Next step', '下一步')}</button>
        <button onClick={leave}>{t('Pause and return', '暫停並返回')}</button>
      </div>
    </> : <Challenge {...scene} key={run?.revision ?? 0} step={steps[index]} index={index} initial={run?.draft ?? blank}
      t={t} busy={busy} submit={submit} />}
  </div>
}

function StudentGames({ lang, userId }: Pick<Props, 'lang' | 'userId'>) {
  const t: Translate = (en, zh) => lang === 'en' ? en : zh
  const { data, busy, failed, load } = useGameData<Library>('/api/me/games', userId)
  const [selected, select] = useState<Game>()
  const [version, choose] = useState('')
  const [wall, open] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const from = useRef<string>()
  const back = () => {
    from.current = selected?.id ?? 'wall'
    select(undefined)
    open(false)
  }
  useEffect(() => {
    if (!selected && !wall && from.current) {
      document.getElementById('game-link-' + from.current)?.focus()
      from.current = undefined
    }
    if (wall) heading.current?.focus()
  }, [selected, wall])
  if (!data) return failed ? <div role="alert">
    {t('Unable to open practice. Check access or refresh.', '未能開啟練習，請檢查權限或重新整理。')}
    <button onClick={() => { select(undefined); void load() }}>{t('Refresh', '重新整理')}</button>
  </div> : <p role="status">{t('Opening games…', '正在開啟練習…')}</p>
  const saved = data.runs.flatMap(run => run.source ? [run.source] : [])
  const suggested = data.missed.filter(word => !saved.some(c => c.contentVersion === word.contentVersion))
  const chosen = [...saved, ...suggested].find(c => c.contentVersion === version)
  if (selected?.id === 'missed' && version !== '1' && !chosen) return <div className="game-library game-flow">
    <p role="alert">{t('This word is no longer available.', '這張詞卡已不可用。')}</p>
    <button onClick={() => { choose(''); back() }}>{t('All games', '所有練習')}</button>
  </div>
  const unfinished = data.runs.find(run => run.source && !run.completed)?.source
  const card = version === '1' ? undefined : chosen ?? unfinished ?? suggested[0] ?? saved[0]
  const runFor = (id: string) => data.runs.find(run => run.activityId === id &&
    run.contentVersion === (id === 'missed' ? card?.contentVersion ?? '1' : '1'))
  const interrupted = games.find(game => {
    const run = runFor(game.id)
    return run && !run.completed
  })
  const next = interrupted ?? games.find(game => game.id === 'spelling' && !runFor(game.id)) ?? games.find(game => !runFor(game.id))
  const completed = new Set(data.runs.filter(run => run.completed).map(run => run.activityId)).size
  const start = async (game: Game) => {
    if (game.id === 'missed') {
      // Save the chosen edition before a review on another device can change the suggestions.
      if (card && !runFor('missed') && !await load({
        ...blank, action: 'pause', activityId: 'missed', contentVersion: card.contentVersion, expectedRevision: 0,
      })) return
      choose(card?.contentVersion ?? '1')
    }
    select(game)
  }
  return <div className={'game-library game-flow game-theme-' + data.theme}>
    {failed && <p role="alert">{t('Could not save. Please try again.', '未能儲存，請再試。')}</p>}
    {wall && data.wallEnabled ? <div ref={heading} tabIndex={-1}>
      <GameWall userId={userId} teacher={false} lang={lang} pins={data.showcase} back={back} /></div> :
      selected ? <Round key={selected.id + (selected.id === 'missed' ? card?.contentVersion ?? '1' : '')}
        game={selected} card={selected.id === 'missed' ? card : undefined} run={runFor(selected.id)}
        busy={busy} save={load} pins={data.showcase} t={t} leave={back} /> : <>
        <header className="game-row">
          <h1 ref={heading}>{t('Practice games', '練習遊戲')}</h1>
          <strong className="game-gold">{completed} {t('buildings lit', '座建築已亮燈')}</strong>
          {data.wallEnabled && <button id="game-link-wall" onClick={() => open(true)}>{t('Class wall', '班級牆')}</button>}
        </header>
        {next && <section className="game-banner" aria-label={t('Your next challenge', '下一個挑戰')}>
          <div className="game-flow">
            <p>{t('Your next challenge', '下一個挑戰')}</p>
            <h2>{t(...scenes[next.id])} · {t(...next.name)}</h2>
            <p>{t(...next.purpose)} {interrupted && t('Continue at step ', '繼續第 ') + ((runFor(next.id)?.progress ?? 0) + 1) + ' / 2'}</p>
            <button className="pilot-primary" disabled={busy} onClick={() => void start(next)}>
              {interrupted ? t('Resume game', '繼續遊戲') : t('Play now', '立即開始')}
            </button>
          </div>
          {next.id === 'spelling' ? <Bay /> : <HarbourFerry />}
        </section>}
        {goals.map(group => <section className="game-group" key={group.icon} aria-labelledby={'goal-' + group.icon}>
          <h2 id={'goal-' + group.icon}><NavIcon name={group.icon} />{t(group.title[0], group.title[1])}</h2>
          <div className="game-grid">{games.filter(game => group.ids.some(id => id === game.id)).map(game => {
            const run = runFor(game.id)
            const name = t(...game.name)
            const label = run?.completed ? t('Review ', '回看') : run ? t('Continue ', '繼續') : t('Start ', '開始')
            return <article className="game-tile game-flow" key={game.id}>
              {game.id === 'spelling' && <Bay/>}
              {game.id === 'speech' && <div className="game-crates" aria-hidden="true"><span>noun</span><span>verb</span><span>adj</span></div>}
              {game.id === 'prepositions' && <PositionPicture/>}
              <h3>{t(...scenes[game.id])}</h3><p><b>{t('Goal','目標')}</b> · {t(...game.purpose)}</p>
              <p className="game-mode">{challengeType(game, t)} · {t('2 steps', '兩步')}</p>
              {game.id === 'missed' && (saved.length || suggested.length ? <label>{t('Choose a word', '選擇單詞')}
                <select disabled={busy} value={card?.contentVersion ?? '1'} onChange={event => choose(event.target.value)}>
                  {saved.length > 0 && <optgroup label={t('Saved practice', '已儲存的練習')}>
                    {saved.map(word => <option key={word.contentVersion} value={word.contentVersion}>
                      {word.word} · {word.sentence}
                    </option>)}
                  </optgroup>}
                  {suggested.length > 0 && <optgroup label={t('Suggested words', '推薦錯詞')}>
                    {suggested.map(word => <option key={word.contentVersion} value={word.contentVersion}>{word.word}</option>)}
                  </optgroup>}
                  <option value="1">{t('Sample', '樣例')}</option>
                </select></label> : <p>{t('Try a sample word.', '先試試樣例詞。')}</p>)}
              <div className="game-row">
                <button className="pilot-primary" id={'game-link-' + game.id} disabled={busy} aria-label={label + name}
                  onClick={() => void start(game)}>
                  {label.trim()} {name}</button>
                {run && <span>{run.completed ? t('Finished', '已完成') : t('Step ', '步驟 ') + (run.progress + 1) + ' / 2'}</span>}
              </div>
            </article>
          })}</div>
        </section>)}
        <GameHarbour completed={completed} t={t}>
          <h3>{t('My colours', '我的配色')}</h3>
          <div className="game-row">{Object.entries(themes).map(([key, name]) => <button key={key} disabled={busy}
            onClick={() => void load({ action: 'dress', theme: key })} aria-pressed={data.theme === key}>{t(name[0], name[1])}</button>)}</div>
        </GameHarbour>
        <section className="game-flow game-panel">
          <h2>{t('My private showcase', '我的私人精選')} · {data.showcase.length} / 4</h2>
          <p>{t('Choose up to four designs after practice. Removing a card also withdraws all shared copies.',
            '完成後可選最多四張卡片。移除卡片會一併撤回所有分享。')}</p>
          <div className="game-grid">{data.showcase.map(pin => {
            const game = games.find(g => g.id === pin.activityId)
            return <article key={pin.id} className="game-flow">
              <Artwork art={pin} t={t} />
              {game && <p>{t(...game.name)}</p>}
              <button disabled={busy} onClick={() => void load({ action: 'remove', id: pin.id })}>
                {t('Remove card', '移除卡片')}</button>
            </article>
          })}</div>
          <p>{t('Trying, reading again and explaining a choice earn process marks. Your answers stay private.',
            '主動嘗試、重讀和解釋想法都可獲得學習印記。答案只供自己查看。')}</p>
        </section>
      </>}
  </div>
}

export function GameLibrary({ lang, role, userId }: Props) {
  if (role === 'guardian') return null
  return role === 'teacher' ? <div className="game-library"><GameWall key={userId} userId={userId} teacher lang={lang} /></div>
    : <StudentGames key={userId} userId={userId} lang={lang} />
}
