import { useLocale } from '../../lib/locale'
import { uiText } from '../../lib/ui-copy'
import { usePracticeProgress } from '../../hooks/usePracticeProgress'
import { workOwner } from '../../lib/learner-work'
import { PageLink } from '../Student/StudentNav'
import { backTo, isMePage } from '../../lib/student-navigation'
import { practiceActivities } from '../../lib/practice-catalog'
import { NavIcon } from '../Layout/RoleLayout'
import { StartingCheckProgress } from './StartingCheck'
import { HarbourFerry } from './PracticeArt'
import { ReadingCompanion } from '../Student/HomeFeature'
import './practice-hub.css'

type Category = keyof typeof practiceActivities
interface Answer { selection: number | null; confirmed: boolean; parts?: string[] }
interface Run { index: number; answers: Answer[] }
const blank = (): Run => ({ index: 0, answers: [] })
const titles: Record<Category, [string, string]> = {
  school: ['校本練習', '尋找線索'], dse: ['文憑試技巧練習', '閱讀短通告'],
  game: ['拼字遊戲', '組合詞語並運用'], chinese: ['中文閱讀', '從短文找線索'],
}
const icons = { school: 'School', dse: 'Work', game: 'Words', chinese: 'Read' } as const
const storageKey = (id: string) => 'lexiguide.practice.v1.' + workOwner() + '.' + id

function PracticeCard({ id }: { id: Category }) {
  const { t } = useLocale()
  const [run] = usePracticeProgress<Run>(storageKey(id), blank())
  const item = practiceActivities[id]
  const count = item.questions.length
  const done = run.answers.filter(answer => answer.confirmed).length
  return <article className={'practice-' + id}>
    <h2><NavIcon name={icons[id]} />{t(item.title, titles[id][0])}</h2>
    <div>
      <p>{run.index >= count ? t('Completed', '已完成') : run.answers.length ? t('In progress', '進行中') : t('Not started', '未開始')}
        {' · '}{t(done + ' of ' + count + ' checked', '已核對 ' + done + ' / ' + count + ' 題')}</p>
      <PageLink lang={id === 'chinese' ? 'zh-Hant' : undefined} href={'#practice/' + id}>
        {t(item.activity, titles[id][1])}
      </PageLink>
    </div>
  </article>
}

export function PracticeHub({ route }: { route: string }) {
  const { lang, t } = useLocale()
  const copy = uiText(lang)
  const [, category, task] = route.split('/')
  const item = Object.hasOwn(practiceActivities, category) ? practiceActivities[category as Category] : undefined
  const [run, save] = usePracticeProgress<Run>(item ? storageKey(category) : null, blank())
  if (!item) return <main className="student-home practice-hub"><div className="portal-content">
    <button className="practice-back" onClick={() => backTo('#student-home')}>{copy('back')}</button>
    <h1>{copy('practice')}</h1>
    <p>{t('Choose a short activity. Work at your own pace and check each answer.', '選一項短練習，按自己的步伐逐題核對答案。')}</p>
    <div className="practice-cards">{(Object.keys(practiceActivities) as Category[]).map(id =>
      <PracticeCard key={id} id={id} />)}</div>
  </div></main>
  const zh = lang === 'zh' || category === 'chinese'
  const text = (en: string, cn: string) => zh ? cn : en
  const base = '#practice/' + category
  const from = history.state?.studentFrom
  const fromMe = typeof from === 'string' && isMePage(from)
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
  const featured = category === 'game' || category === 'chinese'
  const complete = run.index >= item.questions.length
  const descriptions: Record<Category, string> = {
    school: t('Read a short story. Find the detail that explains a choice.', '讀一篇短故事，找出解釋人物選擇的細節。'),
    dse: copy('untimed'),
    game: t('Put two parts together. Then choose how to use the new word.', '拼合兩個部分，再選出新詞的正確用法。'),
    chinese: '阿晴在課室裏發現了一盆小花。讀一讀她做了甚麼，再找出原因。',
  }
  return <main className={'student-home practice-hub practice-' + category} lang={zh ? 'zh-Hant' : 'en'}><div className="portal-content">
    <PageLink className="practice-back" returnTo href={task ? base : fromMe ? from : '#practice'}>{task ? text('Back to practice menu', '返回練習選單')
      : fromMe ? text('Back to My page', '返回個人主頁') : text('All practice', '所有練習')}</PageLink>
    <h1>{t(item.title, titles[category as Category][0])}</h1>
    {!task ? <>
      <section className={featured ? 'practice-intro practice-feature' : 'practice-intro'}>
        <div>
          <p>{complete ? text('Completed', '已完成') : text('Question ', '第 ') + (run.index + 1) + ' / ' + item.questions.length}</p>
          <h2>{t(item.activity, titles[category as Category][1])}</h2>
          <p>{descriptions[category as Category]}</p>
          <PageLink className="practice-open" href={base + '/activity'}>{complete ? text('View result', '查看結果') :
            run.answers.length ? text('Continue exercise', '繼續練習') : text('Start exercise', '開始練習')}</PageLink>
        </div>
        {category === 'game' && <HarbourFerry />}
        {category === 'chinese' && <ReadingCompanion />}
      </section>
      {category === 'dse' && <StartingCheckProgress />}
    </> : <section className="practice-exercise">
        {q ? <><p>{text('Question', '第')} {run.index + 1} / {item.questions.length}</p>
          <p className="reading-sample" lang={item.lang}>{item.passage}</p>{build ? <fieldset><legend>{copy('build')}</legend>
            <p aria-live="polite">{answer.parts?.join(' + ') || copy('prefix')}</p>
            {!answer.confirmed && <>{(answer.parts?.length ? answer.parts.length === 1 ? ['read', 'write'] : [] : ['un', 're']).map(piece =>
              <button key={piece} onClick={() => addPiece(piece)}>{piece}</button>)}
              {!!answer.parts?.length && <button onClick={() => update({ selection: null, confirmed: false, parts: [] })}>{copy('clear')}</button>}</>}
          </fieldset> : <fieldset lang={item.lang}><legend>{q.prompt}</legend>{q.options.map((value, i) => <label key={value}>
            <input type="radio" name="choice" disabled={answer.confirmed} checked={answer.selection === i}
              onChange={() => update({ selection: i, confirmed: false })} /> {value}</label>)}</fieldset>}
          {answer.confirmed ? <><p role="status">{answer.selection === q.answer ? text('Correct.', '答對了。') : text('Read the clue again.', '再看看線索。')} <span lang={item.lang}>{q.why}</span></p>
            <button className="practice-open" onClick={() => save({ ...run, index: run.index + 1 })}>{run.index + 1 === item.questions.length ? text('Finish', '完成') : text('Next question', '下一題')}</button></> :
            <button className="practice-open" disabled={answer.selection === null} onClick={() => update({ ...answer, confirmed: true })}>{text('Check answer', '核對答案')}</button>}</> :
          <><h2>{text('Exercise complete', '完成練習')}</h2>
            <p>{run.answers.filter((a, i) => a.confirmed && a.selection === item.questions[i].answer).length} / {item.questions.length}</p>
            {item.questions.map((question, i) => <article key={question.prompt} lang={item.lang}>
              <h3>{question.prompt}</h3>
              <p><span lang={zh ? 'zh-Hant' : 'en'}>{text('Your answer', '你的答案')}</span> · {run.answers[i].parts?.join(' + ') ?? question.options[run.answers[i].selection!]}</p>
              <p>{question.why}</p>
            </article>)}
            <button className="practice-open" onClick={() => save(blank())}>{text('Try again', '再試一次')}</button></>}
    </section>}</div></main>
}
