import { usePracticeProgress } from '../../hooks/usePracticeProgress'
import { workOwner } from '../../lib/learner-work'
import { PageLink } from '../Student/StudentNav'
import { backTo } from '../../lib/student-navigation'
import { practiceActivities } from '../../lib/practice-catalog'

type Category = keyof typeof practiceActivities
interface Answer { selection: number | null; confirmed: boolean; parts?: string[] }
interface Run { index: number; answers: Answer[] }
const blank = (): Run => ({ index: 0, answers: [] })
export function PracticeHub({ route }: { route: string }) {
  const [, category, task] = route.split('/')
  const item = Object.hasOwn(practiceActivities, category) ? practiceActivities[category as Category] : undefined
  const key = 'lexiguide.practice.v1.' + workOwner() + '.' + category
  const [run, save] = usePracticeProgress<Run>(item ? key : null, blank())
  if (!item) return <main className="student-home"><div className="portal-content"><h1>More practice</h1>
    <button onClick={() => backTo('#student-home')}>← Back</button>
    {Object.entries(practiceActivities).map(([id, a]) => <section key={id} className="portal-card"><h2 lang={a.lang}>{a.title}</h2>
      <PageLink href={'#practice/' + id}>{a.activity}</PageLink></section>)}</div></main>
  const zh = category === 'chinese'
  const text = (en: string, cn: string) => zh ? cn : en
  const base = '#practice/' + category
  const fromMe = history.state?.studentFrom === '#me'
  const q = item.questions[run.index]
  const answer = run.answers[run.index] ?? { selection: null, confirmed: false }
  const build = category === 'game' && run.index === 0
  function addPiece(piece: string) {
    const parts = [...(answer.parts ?? []), piece]
    update({ parts, selection: parts.length < 2 ? null : parts.join('') === 'reread' ? q.answer : 0, confirmed: false })
  }
  function update(next: Answer) {
    const answers = run.answers.slice()
    answers[run.index] = next
    save({ ...run, answers })
  }
  return <main className="student-home" lang={item.lang}><div className="portal-content">
    <PageLink returnTo href={task ? base : fromMe ? '#me' : '#practice'}>{task ? text('Back to practice menu', '返回練習選單')
      : fromMe ? text('Back to My page', '返回個人主頁') : text('All practice', '所有練習')}</PageLink>
    <h1>{item.title}</h1><section className="portal-card classroom-form">
      {category === 'dse' && <p>Original, untimed English reading practice. Results show the answers to these two questions.</p>}
      {!task ? <><h2>{item.activity}</h2><PageLink href={base + '/activity'}>{run.index >= item.questions.length ? text('View result', '查看結果') :
        run.answers.length ? text('Continue exercise', '繼續練習') : text('Start exercise', '開始練習')}</PageLink>
        {category === 'dse' && <PageLink href="#check">Starting check</PageLink>}</> :
        q ? <><p>{text('Question', '第')} {run.index + 1} / {item.questions.length}</p>
          <p>{item.passage}</p>{build ? <fieldset><legend>Build a word that means “read again”.</legend>
            <p aria-live="polite">{answer.parts?.join(' + ') || 'Choose a prefix.'}</p>
            {!answer.confirmed && <>{(answer.parts?.length ? answer.parts.length === 1 ? ['read', 'write'] : [] : ['un', 're']).map(piece =>
              <button key={piece} onClick={() => addPiece(piece)}>{piece}</button>)}
              {!!answer.parts?.length && <button onClick={() => update({ selection: null, confirmed: false, parts: [] })}>Clear pieces</button>}</>}
          </fieldset> : <fieldset><legend>{q.prompt}</legend>{q.options.map((value, i) => <label key={value}>
            <input type="radio" name="choice" disabled={answer.confirmed} checked={answer.selection === i}
              onChange={() => update({ selection: i, confirmed: false })} /> {value}</label>)}</fieldset>}
          {answer.confirmed ? <><p role="status">{answer.selection === q.answer ? text('Correct.', '答對了。') : text('Read the clue again.', '再看看線索。')} {q.why}</p>
            <button onClick={() => save({ ...run, index: run.index + 1 })}>{run.index + 1 === item.questions.length ? text('Finish', '完成') : text('Next question', '下一題')}</button></> :
            <button disabled={answer.selection === null} onClick={() => update({ ...answer, confirmed: true })}>{text('Check answer', '核對答案')}</button>}</> :
          <><h2>{text('Exercise complete', '完成練習')}</h2>
            <p>{run.answers.filter((a, i) => a.confirmed && a.selection === item.questions[i].answer).length} / {item.questions.length}</p>
            <button onClick={() => save(blank())}>{text('Try again', '再試一次')}</button></>}
    </section></div></main>
}
