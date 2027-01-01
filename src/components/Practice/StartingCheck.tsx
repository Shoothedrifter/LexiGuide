import { useLocale } from '../../lib/locale'
import { uiText } from '../../lib/ui-copy'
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
  const { t, lang } = useLocale()
  const copy = uiText(lang)
  const completed = startingSkills.filter(skill => read(skill).done)
  return <section className="card"><h3>{copy('startingChecks')}</h3>
    <p>{t(completed.length + ' of ' + startingSkills.length + ' skills completed', '已完成 ' + completed.length + ' / ' + startingSkills.length + ' 項技能練習')}</p>
    {completed.length > 0 && <p>{t('Completed', '已完成')} · {completed.map(copy).join(t(', ', '、'))}</p>}
    <PageLink href="#check">{copy('startingCheck')}</PageLink>
  </section>
}

export function StartingCheck({ skill }: { skill?: string }) {
  const { t, lang } = useLocale()
  const copy = uiText(lang)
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
  function display(answer: string) {
    if (key === 'speaking') {
      const labels = ['一個詞語', '一句話', '幾句連貫的說話', '我想稍後再試']
      return t(answer, labels[choices.speaking.indexOf(answer)] ?? answer)
    }
    return key !== 'writing' && answer === 'I am not sure' ? t(answer, '我不確定') : <span lang="en">{answer}</span>
  }
  return <main className="student-home"><div className="portal-content"><h1>{copy('startingCheck')}</h1>
    {key ? <section className="portal-card classroom-form">
      <PageLink returnTo href="#check">{copy('allSkills')}</PageLink><h2>{copy(key)}</h2>
      {response.done && response.revision === undefined ? <><p>{t('Your response', '你的答案')} · {display(response.answer)}</p>
        {key === 'reading' && <p>{copy('rosa')}</p>}
        {key === 'words' && <p>{copy('pavement')}</p>}
        {key === 'speaking' && <p>{copy('speakingCheck')}</p>}
        <button onClick={() => save({ ...response, revision: response.answer })}>{copy('revisit')}</button></> :
        <><p lang="en">{prompts[key]}</p>
          {key === 'writing' ? <div><label htmlFor="check-writing">{copy('response')}</label><textarea id="check-writing" maxLength={1500} value={value} onChange={e => edit(e.target.value)} /></div> :
            choices[key].map(option => <label key={option}><input type="radio" name="response" checked={value === option}
              onChange={() => edit(option)} /> {display(option)}</label>)}
          <button disabled={!value.trim()} onClick={() => save({ answer: value, done: true })}>{response.done ? copy('saveRevised') : copy('finishSkill')}</button>
          {response.done && <button onClick={() => save({ answer: response.answer, done: true })}>{copy('cancelChanges')}</button>}
          <PageLink returnTo href="#check">{copy('pause')}</PageLink></>}</section> :
      <><button onClick={() => backTo('#student-home')}>{copy('back')}</button><section className="portal-card"><h2>{copy('chooseSkill')}</h2>
        {startingSkills.map(s => {
          const saved = read(s)
          const label = saved.revision !== undefined ? copy('continueRevision') : saved.done ? copy('viewAnswer') : saved.answer ? copy('continueWork') : copy('start')
          return <p key={s}><PageLink href={'#check/' + s}>{copy(s)} · {label}</PageLink></p>
        })}
      </section></>}
  </div></main>
}
