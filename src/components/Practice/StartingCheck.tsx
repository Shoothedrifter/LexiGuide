import { usePracticeProgress } from '../../hooks/usePracticeProgress'
import { PageLink } from '../Student/StudentNav'
import { backTo } from '../../lib/student-navigation'
import { workOwner } from '../../lib/learner-work'
import { startingSkills } from '../../lib/practice-catalog'

type Skill = typeof startingSkills[number]
interface Response { answer: string; done: boolean; revision?: string }
const empty: Response = { answer: '', done: false }
function read(skill: Skill): Response {
  return JSON.parse(localStorage.getItem('lexiguide.starting-check.' + workOwner() + '.' + skill) ?? 'null') ?? empty
}

export function StartingCheckProgress() {
  const completed = startingSkills.filter(skill => read(skill).done)
  return <section className="card"><h3>Starting checks</h3>
    <p>{completed.length} of {startingSkills.length} skills completed</p>
    {completed.length > 0 && <p>Completed · {completed.join(', ')}</p>}
    <PageLink href="#check">Starting check</PageLink>
  </section>
}

export function StartingCheck({ skill }: { skill?: string }) {
  const prefix = 'lexiguide.starting-check.' + workOwner() + '.'
  const key = skill && startingSkills.includes(skill as Skill) ? skill as Skill : null
  const [response, save] = usePracticeProgress<Response>(key ? prefix + key : null, empty)
  const value = response.revision ?? response.answer
  function edit(answer: string) {
    save(response.done ? { ...response, revision: answer } : { answer, done: false })
  }
  const prompts = {
    reading: 'At noon the last bus left. Rosa decided to walk home. Which sentence tells us what Rosa decided?',
    words: 'Which word means “a path at the side of a road for people walking”?',
    writing: 'Write three sentences introducing a place you know.',
    speaking: 'Describe a place you know aloud. How much could you say?',
  }
  const choices = { reading: ['At noon the last bus left.', 'Rosa decided to walk home.', 'I am not sure'],
    words: ['Pavement', 'Ticket', 'I am not sure'], speaking: ['One word', 'A sentence', 'Several connected sentences', 'I would like to try later'] }
  return <main className="student-home"><div className="portal-content"><h1>Starting check</h1>
    {key ? <section className="portal-card classroom-form">
      <PageLink returnTo href="#check">All skills</PageLink><h2>{key}</h2>
      {response.done && response.revision === undefined ? <><p>Your response · {response.answer}</p>
        {key === 'reading' && <p>The sentence about Rosa deciding to walk states her choice.</p>}
        {key === 'words' && <p>Pavement names the path beside a road.</p>}
        {key === 'speaking' && <p>This is your own speaking check-in.</p>}
        <button onClick={() => save({ ...response, revision: response.answer })}>Revisit response</button></> :
        <><p>{prompts[key]}</p>
          {key === 'writing' ? <div><label htmlFor="check-writing">My response</label><textarea id="check-writing" maxLength={1500} value={value} onChange={e => edit(e.target.value)} /></div> :
            choices[key].map(option => <label key={option}><input type="radio" name="response" checked={value === option}
              onChange={() => edit(option)} /> {option}</label>)}
          <button disabled={!value.trim()} onClick={() => save({ answer: value, done: true })}>{response.done ? 'Save revised response' : 'Finish this skill'}</button>
          {response.done && <button onClick={() => save({ answer: response.answer, done: true })}>Cancel changes</button>}
          <PageLink returnTo href="#check">Stop for now</PageLink></>}</section> :
      <><button onClick={() => backTo('#student-home')}>← Back</button><section className="portal-card"><h2>Choose a skill</h2>
        {startingSkills.map(s => {
          const saved = read(s)
          const label = saved.revision !== undefined ? 'Continue revision' : saved.done ? 'View response' : saved.answer ? 'Continue' : 'Start'
          return <p key={s}><PageLink href={'#check/' + s}>{s} · {label}</PageLink></p>
        })}
      </section></>}
  </div></main>
}
