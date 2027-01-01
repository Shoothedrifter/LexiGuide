import { useEffect, useRef, useState } from 'react'
import type { Lang } from '../EvidenceReading/reading-api'
import { games, groups, stepsFor, type Game, type GameStep, type MissedWord } from '../../lib/game-catalog'
import { Artwork, captions, designs, GameWall, useGameData, type Pin, type Translate } from './GameWall'
import './game-library.css'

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
    <p lang="en">{step.source}</p>
    <p lang="en">{step.prompt}</p>
    <p><strong>{t('Your answer', '你的答案')}</strong> · <span lang="en">{item.answer.replaceAll('|', ' ')}</span></p>
    {item.explanation && <p>{item.explanation}</p>}
    <strong>{step.kind === 'clue' ? t('Read your clue as a guesser', '試從猜謎者的角度重讀') :
      correct ? t('That fits.', '答對了。') : t('Look at the clue again.', '再看看線索。')}</strong>
    <p lang="en">{step.feedback}</p>
  </article>
}

function Challenge({ step, index, initial, busy, t, submit, replay = false }: {
  step: GameStep; index: number; initial: Answer; busy: boolean; t: Translate; replay?: boolean
  submit: (item: Answer, check: boolean) => void
}) {
  const [item, edit] = useState(initial)
  const setAnswer = (answer: string) => edit({ ...item, answer })
  const parts = item.answer ? item.answer.split('|') : []
  const available = [...(step.options ?? [])]
  if (step.kind === 'arrange') for (const part of parts) {
    const position = available.indexOf(part)
    if (position !== -1) available.splice(position, 1)
  }
  const clueReady = item.answer.trim().split(/\s+/).length >= 3 && !item.answer.toLowerCase().includes(step.answer)
  const ready = item.answer.trim() && (step.kind !== 'arrange' || !available.length) && (step.kind !== 'clue' || clueReady)
  const reading = useRef<HTMLParagraphElement>(null)
  return <section className="game-panel game-flow">
    <p className="game-kicker">{t('Step ' + (index + 1) + ' of 2', '第 ' + (index + 1) + ' 步，共 2 步')}</p>
    <p ref={reading} tabIndex={-1} lang="en" className={'game-source' + (item.reread ? ' game-reread' : '')}>{step.source}</p>
    <button disabled={busy} aria-pressed={item.reread} onClick={() => {
      edit({ ...item, reread: true })
      reading.current?.focus()
    }}>{t('Read again', '重讀線索')}</button>
    <h2 lang="en">{step.prompt}</h2>
    {step.kind === 'arrange' ? <>
      <p>{t('Select the pieces in order. Undo to change your last choice.', '按順序選擇，按復原可更改上一步。')}</p>
      <p className="game-pieces" aria-live="polite" lang="en">{parts.join(' · ') || '…'}</p>
      <div className="game-row">
        {[...new Set(available)].map(piece => <button lang="en" disabled={busy} key={piece}
          onClick={() => setAnswer([...parts, piece].join('|'))}>{piece}</button>)}
        <button disabled={busy || !parts.length} onClick={() => setAnswer(parts.slice(0, -1).join('|'))}>{t('Undo', '復原')}</button>
      </div>
    </> : step.kind === 'choose' ? <div className="game-row">
      {step.options?.map(option => <button lang="en" disabled={busy} key={option}
        aria-pressed={item.answer === option} onClick={() => setAnswer(option)}>{option}</button>)}
    </div> : <>
      {step.kind === 'clue' && <p>{t('Write at least three words. Leave out the secret word and personal details.',
        '最少寫三個英文單詞，不要寫出謎底或個人資料。')}</p>}
      <label>{t('Your answer', '你的答案')}
        <input lang="en" type="text" spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="none"
          maxLength={300} disabled={busy} value={item.answer} onChange={event => setAnswer(event.target.value)} /></label>
    </>}
    <label>{t('Explain your thinking (optional, private)', '解釋你的想法（選填，私人）')}
      <input disabled={busy} autoComplete="off" maxLength={300} value={item.explanation}
        onChange={event => edit({ ...item, explanation: event.target.value })} /></label>
    <div className="game-row">
      <button className="game-primary" disabled={busy || !ready} onClick={() => submit(item, true)}>{t('Check answer', '核對答案')}</button>
      <button disabled={busy} onClick={() => submit(item, false)}>
        {replay ? t('Back to saved work', '返回練習記錄') : t('Pause and return', '暫停並返回')}</button>
    </div>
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
  const steps = stepsFor(game, card)
  const index = replay?.length ?? run?.progress ?? 0
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [index, feedback])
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
    <h1 tabIndex={-1} ref={heading}>{t(...game.name)}</h1>
    {replay ? <>
      <p>{t('This extra round stays on this screen. Your saved work and marks stay the same.',
        '加練只在這個畫面顯示，原有練習記錄和印記會保留。')}</p>
      {feedback ? <>
        {index === 2 && <h2>{t('Practice round complete', '完成加練')}</h2>}
        <Feedback step={steps[index - 1]} item={replay[index - 1]} t={t} />
        {index === 1 && <button onClick={() => show(false)}>{t('Next step', '下一步')}</button>}
        <button onClick={() => setReplay(undefined)}>{t('Back to saved work', '返回練習記錄')}</button>
      </> : <Challenge step={steps[index]} index={index} initial={blank} busy={false} t={t} submit={submit} replay />}
    </> : run?.completed ? <>
      <h2>{t('Activity complete', '練習完成')}</h2>
      <p>{t('Your process marks', '你的學習印記')}</p>
      <ul className="game-row game-marks">{run.rewards.map(key => <li key={key}>{t(rewards[key][0], rewards[key][1])}</li>)}</ul>
      <div className="game-row">
        <button disabled={busy} onClick={leave}>{t('All games', '所有練習')}</button>
        <button disabled={busy} onClick={() => { setReplay([]); show(false) }}>{t('Practise again', '再練一次')}</button>
      </div>
      {run.answers.map((answer, i) => <Feedback key={i} item={answer} step={steps[i]} t={t} />)}
      <PinMaker run={run} pins={pins} {...controls} />
    </> : feedback && run?.answers.length ? <>
      <Feedback step={steps[0]} item={run.answers[0]} t={t} />
      <div className="game-row">
        <button className="game-primary" onClick={() => show(false)}>{t('Next step', '下一步')}</button>
        <button onClick={leave}>{t('Pause and return', '暫停並返回')}</button>
      </div>
    </> : <Challenge key={run?.revision ?? 0} step={steps[index]} index={index} initial={run?.draft ?? blank}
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
        <div className="game-banner game-row">
          <div>
            <p className="game-kicker">{t('English · at your pace', '英語 · 按自己的步伐')}</p>
            <h1 ref={heading}>{t('Practice games', '練習遊戲')}</h1>
            <p>{t('Try a pair of challenges. Earn marks for trying, reading again and explaining your thinking.',
              '每項有兩個挑戰。嘗試、重讀和解釋想法都可獲得印記。')}</p>
          </div>
          {data.wallEnabled && <button id="game-link-wall" onClick={() => open(true)}>{t('Class wall', '班級牆')}</button>}
        </div>
        {groups.map(group => <section className="game-flow" key={group.title[0]}>
          <h2>{t(...group.title)}</h2>
          <div className="game-grid">{group.games.map(game => {
            const run = runFor(game.id)
            const name = t(...game.name)
            const label = run?.completed ? t('Review ', '回看') : run ? t('Continue ', '繼續') : t('Start ', '開始')
            return <article className="game-panel game-tile game-flow" key={game.id}>
              <h3>{name}</h3><p>{t(...game.purpose)}</p>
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
                <button id={'game-link-' + game.id} disabled={busy} aria-label={label + name}
                  onClick={() => void start(game)}>
                  {label.trim()}</button>
                {run && <span>{run.completed ? t('Finished', '已完成') : t('Step ', '步驟 ') + (run.progress + 1) + ' / 2'}</span>}
              </div>
            </article>
          })}</div>
        </section>)}
        <section className="game-flow">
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
          <h3>{t('My colours', '我的配色')}</h3>
          <div className="game-row">{Object.entries(themes).map(([key, name]) => <button key={key} disabled={busy}
            onClick={() => void load({ action: 'dress', theme: key })} aria-pressed={data.theme === key}>{t(name[0], name[1])}</button>)}</div>
        </section>
      </>}
  </div>
}

export function GameLibrary({ lang, role, userId }: Props) {
  if (role === 'guardian') return null
  return role === 'teacher' ? <div className="game-library"><GameWall key={userId} userId={userId} teacher lang={lang} /></div>
    : <StudentGames key={userId} userId={userId} lang={lang} />
}
