import { useLayoutEffect, useRef, useState } from 'react'
import type { GameStep } from '../../lib/game-catalog'
import type { Translate } from './GameWall'
import { Listen } from './GameHarbour'

type Puzzle = { story: string[]; question: string; choices: string[]; solution: string; reason: string }
const samples: Puzzle[] = [
  { story: ['Kit stood by the stage door.', 'His hands shook as he held the first page.', 'He took three deep breaths before stepping out.'],
    question: 'How did Kit feel?', choices: ['Excited', 'Nervous'], solution: 'Nervous', reason: 'The shaking hands are a clue.' },
  { story: ['Jo slipped a small box behind the sofa.', 'She carried a cake into the next room.', 'When Dad came in, everyone began to sing.'],
    question: 'What was Jo planning?', choices: ['A birthday surprise', 'A music lesson'], solution: 'A birthday surprise', reason: 'A hidden box, a cake and singing go together at a birthday party.' },
]
const ferry: Puzzle[] = [
  { story: ['A strong wind warning is in force.', 'Fast ferries to Peng Chau have stopped.', 'Slow ferries will run until 9.55 pm from Pier 6.'],
    question: 'You live on Peng Chau. What do you do?', choices: ['Wait for the fast ferry', 'Walk to Pier 6', 'Go home by train'],
    solution: 'Walk to Pier 6', reason: 'The slow ferries are still running from Pier 6.' },
  { story: ['The next slow ferry leaves at 9.40 pm.', 'Passengers for Peng Chau may board now.', 'The boat at Pier 7 goes to Cheung Chau.'],
    question: 'You have a ticket to Peng Chau. What next?', choices: ['Go to Pier 7', 'Take the slow ferry', 'Wait until 10 pm'],
    solution: 'Take the slow ferry', reason: 'Boarding has started and the ferry goes to your island.' },
]

function PuzzleCard({ puzzle, title, t, next }: { puzzle: Puzzle; title: string; t: Translate; next?: () => void }) {
  const [choice, pick] = useState('')
  const feedback = useRef<HTMLDivElement>(null)
  const lastAnswer = useRef<HTMLButtonElement | null>(null)
  useLayoutEffect(() => {
    if (choice) feedback.current?.focus()
    else lastAnswer.current?.focus()
  }, [choice])
  const solved = choice === puzzle.solution
  return <div className="game-split">
    <article className="game-notice game-flow">
      <strong>{title}</strong>
      {puzzle.story.map((line,i) => <p key={i} lang="en">{line}</p>)}
      <Listen text={puzzle.story.join(' ')} t={t} />
    </article>
    <div className="game-flow">
      <h2 lang="en">{puzzle.question}</h2>
      <div className="game-options game-flow">
        {puzzle.choices.map(answer => <button lang="en" key={answer} aria-pressed={choice === answer}
          onClick={event => { lastAnswer.current = event.currentTarget; pick(answer) }} disabled={!!choice}>{answer}</button>)}
      </div>
      {choice && <div role="status" tabIndex={-1} ref={feedback} className="game-flow game-response">
        <p lang="en">{solved ? puzzle.reason : 'Have another look at the clues.'}</p>
        {solved ? next && <button className="game-primary" onClick={next}>{t('Next stop', '下一站')}</button>
          : <button onClick={() => pick('')}>{t('Try again', '再試一次')}</button>}
      </div>}
    </div>
  </div>
}

export function FerryRoute({ t }: { t: Translate }) {
  const [stop, change] = useState(0)
  return <div className="game-flow">
    <p className="game-strip">{t('A side trip · stays on this screen', '支線任務・只在此頁顯示')}</p>
    <p>{['● ··· ○ ··· ○   Central, 9.10 pm','● ··· ● ··· ○   Pier 6, 9.30 pm','● ··· ● ··· ●   Peng Chau'][stop]}</p>
    {stop === ferry.length ? <>
      <h2 role="status">{t('You made it home.', '你回到家了。')}</h2>
      <button onClick={() => change(0)}>{t('Travel again', '再走一次')}</button>
    </> : <PuzzleCard key={stop} puzzle={ferry[stop]} title={t('Notice at the pier', '碼頭告示')} t={t} next={() => change(stop + 1)} />}
  </div>
}

export function ClueMenu({ t, write, leave }: { t: Translate; write: () => void; leave: () => void }) {
  const [sample, solve] = useState<Puzzle>()
  const [secret, choose] = useState('')
  const [lines, edit] = useState(['','',''])
  const [preview, show] = useState(false)
  const back = () => { solve(undefined); choose(''); edit(['','','']); show(false) }
  const secrets = ['Someone is nervous', 'Someone is tired', 'Someone is hiding something']
  if (sample || secret) return <div className="game-flow">
    <button onClick={back}>{t('Back to Clue Maker', '返回謎語工房')}</button>
    {sample ? <PuzzleCard puzzle={sample} title={t('Practice story', '示例故事')} t={t}/> : preview ? <>
      <PuzzleCard title={t('My practice story', '我的練習故事')} t={t} puzzle={{
        story: lines.filter(line => line.trim()), question: 'What is the secret?', choices: secrets,
        solution: secret, reason: 'Which detail gave the secret away?',
      }}/>
      <button onClick={() => show(false)}>{t('Edit my clue', '編輯線索')}</button>
    </> : <div className="game-flow game-writer">
      <p>{t('Your secret', '你的秘密')}</p><h2 lang="en">{secret}</h2>
      <p>{t('Describe what the person does. Leave out names and private details. This story stays on this screen.',
        '描述人物的舉動，請勿加入姓名或個人資料。故事只在本頁顯示。')}</p>
      {lines.map((line,i) => <label key={i}>{[t('Clue 1', '線索一'),t('Clue 2', '線索二'),t('A true but unrelated detail (optional)', '無關的真實細節（選填）')][i]}
        <input lang="en" value={line} autoComplete="off" spellCheck={false} maxLength={300}
          onChange={event => edit(lines.map((old,j) => i === j ? event.target.value : old))}/></label>)}
      <button className="game-primary" disabled={!lines[0].trim() || !lines[1].trim()} onClick={() => show(true)}>{t('Try my puzzle', '試玩謎題')}</button>
    </div>}
  </div>
  return <div className="game-flow">
    <button onClick={leave}>{t('All games', '所有練習')}</button>
    <h2>{t('Write two private riddles', '寫兩個私人謎語')}</h2>
    <p>{t('Hide a word inside your clues. Your saved riddles are only for you.', '把單詞藏在線索中。儲存的謎語只供自己查看。')}</p>
    <button className="game-primary" onClick={write}>{t('Write a riddle', '編寫謎語')}</button>
    <h3>{t('Pick a secret for a story · unsaved', '選個秘密寫故事・不會儲存')}</h3>
    <div className="game-options game-secrets">{secrets.map(s=><button key={s} lang="en" onClick={() => choose(s)}>{s}</button>)}</div>
    <h3>{t('Solve a sample puzzle', '解開示例謎題')}</h3>
    {samples.map((p,i) => <div className="game-row game-sample" key={p.question}>
      <strong lang="en">{p.question}</strong>
      <button onClick={() => solve(p)} aria-label={i === 0 ? t('Solve the first puzzle', '解開第一個謎題') : t('Solve the second puzzle', '解開第二個謎題')}>{t('Solve', '解謎')}</button>
    </div>)}
  </div>
}

export function CluePreview({ step, text, t, back }: { step: GameStep; text: string; t: Translate; back: () => void }) {
  return <div className="game-flow">
    <PuzzleCard puzzle={{story: [text], question: 'What is the secret word?', choices: ['book', 'umbrella', 'newspaper'],
      solution: step.answer, reason: step.feedback }} title={t('My private clue', '我的私人線索')} t={t}/>
    <button onClick={back}>{t('Edit my clue', '編輯線索')}</button>
  </div>
}
