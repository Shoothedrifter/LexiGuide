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
function progressLabel(saved: Response, copy: ReturnType<typeof uiText>) {
  if (saved.revision !== undefined) return copy('continueRevision')
  if (saved.done) return copy('viewAnswer')
  return saved.answer ? copy('continueWork') : copy('start')
}

function read(skill: Skill): Response {
  return JSON.parse(localStorage.getItem('lexiguide.starting-check.' + workOwner() + '.' + skill) ?? 'null') ?? empty
}

export function StartingCheckProgress() {
  const { t, lang } = useLocale()
  const copy = uiText(lang)
  const checks = startingSkills.map(skill => ({ skill, saved: read(skill) }))
  const completed = checks.filter(({ saved }) => saved.done).length
  const total = checks.length
  return <section className="check-progress"><h3>{copy('startingChecks')}</h3>
    <p>{t(completed + ' of ' + total + ' skills completed', '已完成 ' + completed + ' / ' + total + ' 項技能練習')}</p>
    <progress aria-label={copy('startingChecks')} value={completed} max={total} />
    <ul>{checks.map(({ skill, saved }) => {
      const label = progressLabel(saved, copy)
      return <li key={skill}><span>{copy(skill)}{saved.done && <small> · {t('Completed', '已完成')}</small>}</span>
        <PageLink href={'#check/' + skill} aria-label={copy(skill) + ' · ' + label}>{label}</PageLink></li>
    })}</ul>
    <PageLink href="#check">{copy('startingCheck')}</PageLink>
  </section>
}

export function StartingCheck({ skill }: { skill?: string }) {
  const { t, lang } = useLocale()
  const copy = uiText(lang)
  const prefix = 'lexiguide.starting-check.' + workOwner() + '.'
  const key = skill && startingSkills.includes(skill as Skill) ? skill as Skill : null
  const [response, save] = usePracticeProgress<Response>(key ? prefix + key : null, empty)
  const from = history.state?.studentFrom
  const back = ['#me/setup', '#me/progress', '#practice/dse'].includes(from) ? from : '#check'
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
    words: ['Pavement', 'Ticket', 'I am not sure'], speaking: ['One word', 'A sentence', 'Several connected sentences'] }
  function display(answer: string) {
    if (key === 'speaking') {
      const labels = ['一個詞語', '一句話', '幾句連貫的說話']
      return t(answer, labels[choices.speaking.indexOf(answer)] ?? answer)
    }
    return key !== 'writing' && answer === 'I am not sure' ? t(answer, '我不確定') : <span lang="en">{answer}</span>
  }
  const descriptions = {
    reading: t('1 question · Read a short text and choose a sentence.', '1 題 · 讀短文並選出一句話。'),
    words: t('1 question · Choose the word that fits its meaning.', '1 題 · 根據意思找出詞語。'),
    writing: t('1 response · Describe a place in three sentences.', '1 題 · 用三句話描述一個地方。'),
    speaking: t('1 self-check · Describe a place aloud. No recording.', '1 項自評 · 口述一個地方，不會錄音。'),
  }
  return <main className="student-home check-space"><div className="portal-content">
    <header className="check-bar"><h1>{key ? copy(key) : copy('startingCheck')}</h1>
      {key ? <PageLink returnTo href={back}>{back === '#check' ? copy('allSkills') : copy('back')}</PageLink> : <button onClick={() => backTo('#student-home')}>{copy('back')}</button>}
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
          {key === 'speaking' && <p>{t('Self-check only. No recording.', '只作自評，不會錄音。')}</p>}
          {key === 'writing' ? <div><label htmlFor="check-writing">{copy('response')}</label><textarea id="check-writing" maxLength={1500} value={value} onChange={e => edit(e.target.value)} /></div> :
            choices[key].map(option => <label key={option}><input type="radio" name="response" checked={value === option}
              onChange={() => edit(option)} /> {display(option)}</label>)}
          <button disabled={!value.trim()} onClick={() => save({ answer: value, done: true })}>{response.done ? copy('saveRevised') : copy('finishSkill')}</button>
          {response.done && <button onClick={() => save({ answer: response.answer, done: true })}>{copy('cancelChanges')}</button>}
          <PageLink returnTo href={back}>{!value && !response.done ? t('Skip for now', '暫時跳過') : copy('pause')}</PageLink></>}</section></div> :
      <section className="check-list"><h2>{copy('chooseSkill')}</h2>
        <p>{t('Choose where to start practising. These four sample checks are ungraded. You can skip, pause or revise any response in this browser.',
          '選擇想開始練習的技能。這四項示例練習不計分，可以跳過、暫停，或在此瀏覽器修改答案。')}</p>
        {startingSkills.map(s => {
          const saved = read(s)
          const label = progressLabel(saved, copy)
          return <div key={s}><div><strong>{copy(s)}</strong><p>{descriptions[s]}</p></div>
            <PageLink href={'#check/' + s} aria-label={copy(s) + ' · ' + label}>{label}</PageLink></div>
        })}
      </section>}
  </div></main>
}
