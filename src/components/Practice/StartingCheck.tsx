import { Harbour } from './Harbour'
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
  return <section className="check-progress"><h3>{copy('startingChecks')}</h3>
    <ul>{startingSkills.map(skill => <li key={skill}><span>{copy(skill)}</span><strong>{completed.includes(skill) ? t('Completed', '已完成') : read(skill).answer ? copy('continueWork') : t('Not done', '未完成')}</strong></li>)}</ul>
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
    reading: 'Which sentence tells us what Rosa decided?',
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
  const descriptions = {
    reading: t('Read a short text and choose a sentence.', '讀短文並選出一句話。'),
    words: t('Find a word from its meaning.', '根據意思找出詞語。'),
    writing: t('Write three sentences.', '寫三句話。'),
    speaking: t('Describe a place, then rate your response.', '描述一個地方，然後自評。'),
  }
  return <main className="student-home check-space"><div className="portal-content">
    <header className="check-bar"><h1>{key ? copy(key) : copy('startingCheck')}</h1>
      {key ? <PageLink returnTo href="#check">{copy('allSkills')}</PageLink> : <button onClick={() => backTo('#student-home')}>{copy('back')}</button>}
    </header>
    {key ? <div className={'check-activity check-' + key}>
      {key === 'reading' && <article lang="en"><h2>The last bus</h2><p className="reading-sample">At noon the last bus left. Rosa decided to walk home.</p></article>}
      {key === 'speaking' && <Harbour t={t} />}
      <section className="check-response">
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
          <PageLink returnTo href="#check">{copy('pause')}</PageLink></>}</section></div> :
      <section className="check-list"><h2>{copy('chooseSkill')}</h2>
        <p>{t('Try one skill or all four. Take your time and come back to any unfinished response.', '可試做一項或全部四項。不限時間，未完成的答案可稍後繼續。')}</p>
        {startingSkills.map(s => {
          const saved = read(s)
          const label = saved.revision !== undefined ? copy('continueRevision') : saved.done ? copy('viewAnswer') : saved.answer ? copy('continueWork') : copy('start')
          return <div key={s}><div><strong>{copy(s)}</strong><p>{descriptions[s]}</p></div>
            <PageLink href={'#check/' + s} aria-label={copy(s) + ' · ' + label}>{label}</PageLink></div>
        })}
      </section>}
  </div></main>
}
