import type { ReactNode } from 'react'
import { TASKS, type TaskType } from '../../../shared/tasks'
import { useLocale } from '../../lib/locale'
import { loadSessions, type Student } from '../../lib/store'
import { activityRoute, navigate } from '../../lib/student-navigation'
import { PageLink } from '../Student/StudentNav'
import { loadPacks, dayAfter } from '../../lib/word-packs'
import { personalWritingKey, resumeWriting } from '../Writing/WritingStudio'
import { practiceActivities } from '../../lib/practice-catalog'
import { personalTasks } from '../../lib/writing-tasks'
import { readingLessons } from '../../lib/reading-lessons'
import { existingAttempt, lastReadingPosition, lastCompletion, recentLesson, readingShortcutLabel } from '../EvidenceReading/reading-api'
import { HomeFeature, PlanCheck } from '../Student/HomeFeature'
import './student-home.css'
import './welcome-screen.css'

interface Props {
  student: Student | null
  busy: boolean
  onMaterials?: () => void
  status: ReactNode
}

const activities = [
  { type: 'reading', label: 'Read', labelZh: '閱讀', detailZh: '找出短篇故事的主旨。', detail: 'Find the main idea in a short story.' },
  { type: 'writing', label: 'Write', labelZh: '寫作', detailZh: '寫下一個讓你難忘的日子。', detail: 'Tell a story about a day you remember.' },
  { type: 'vocabulary', label: 'Words', labelZh: '詞彙', detailZh: '練習運用表達感受的詞語。', detail: 'Practise using words for feelings.' },
] as const

export function WelcomeScreen({ student, busy, onMaterials, status }: Props) {
  const { t, lang } = useLocale()
  const reading = recentLesson()
  const attempt = existingAttempt(reading)
  const position = lastReadingPosition(attempt)
  // A blank teacher report can reserve an attempt before the student opens the story.
  const completed = position ? position.stage === 'done' && !position.checking : Boolean(attempt && lastCompletion(reading))
  const first = !position && !completed
  const why = first ? t('This is a sample story for your first reading.', '第一次閱讀，可以由這篇示例故事開始。')
    : completed ? t('You finished this story. Review your answers.', '你已讀完這篇故事，可以回看答案。')
    : t('Continue the story you last opened.', '繼續上次開啟的故事。')
  const shortcut = position ? readingShortcutLabel(reading, lang)
    : completed ? t('View completed reading', '回看已完成的閱讀') : t('Start reading', '開始閱讀')
  const today = new Date()
  const completedToday = new Set((student ? loadSessions(student.studentId) : [])
    .filter(session => session.completed && new Date(session.date).toDateString() === today.toDateString())
    .map(session => session.goalType))
  if (readingLessons.some(lesson => {
    const completed = lastCompletion(lesson)
    return completed && new Date(completed).toDateString() === today.toDateString()
  })) completedToday.add('reading')
  const completedCount = activities.filter(({ type }) => completedToday.has(type)).length

  const duePack = loadPacks().find(p => p.cards.some(c => c.due <= dayAfter()))
  function start(activity: TaskType | 'all') {
    if (activity === 'reading') navigate(reading.reader)
    else if (activity === 'writing') navigate('#write/task/story/' + resumeWriting(personalWritingKey('story')))
    else navigate(activityRoute[activity])
  }

  const intro = first ? t('Start here', '由這裏開始')
    : completed ? t('Reading complete', '閱讀完成') : t('Continue reading', '繼續閱讀')
  const progress = position && !completed && !position.checking
    ? t(`Question ${position.index + 1} of ${position.total}`, `第 ${position.index + 1} 題，共 ${position.total} 題`)
    : undefined
  const meta = progress ?? [reading.grade, reading.minutes && t(`${reading.minutes} min`, `${reading.minutes} 分鐘`)]
    .filter(Boolean).join(' · ')

  return (
    <div className="student-home" id="student-home">
      <main className="portal-content student-content home-dashboard">
        {status}
        <div className="home-greeting">
          <h1>{student ? t('Hello ' + student.name, student.name + '，你好') : t('Hello!', '你好！')}</h1>
          <span>{today.toLocaleDateString(t('en-GB', 'zh-HK'), { weekday: 'long', day: 'numeric', month: 'long' })}
            <strong>{t('English practice', '英語練習')}</strong>
          </span>
        </div>
        <HomeFeature eyebrow={intro} title={<span lang="en">{reading.title}</span>} meta={meta}
          description={<p><span>{why}</span>{first && <> {t(reading.description, reading.descriptionZh)}</>}</p>}
          disabled={busy} label={shortcut} onOpen={() => start('reading')}
          actions={<>
            {first && <PageLink href={reading.preview}>{t('Read first', '先讀故事')}</PageLink>}
            <PageLink href="#read">{t('Choose another story', '選其他故事')}</PageLink>
            <button type="button" disabled={busy} onClick={() => start('all')}>{t('See all activities →', '查看所有活動 →')}</button>
          </>} />
        <section className="home-plan" aria-labelledby="plan-title">
          <header className="home-plan-head">
            <h2 id="plan-title"><PlanCheck />{t('Your plan for today', '今天的學習計劃')}</h2>
            <span>{t(completedCount + ' of ' + activities.length + ' skills practised', '已練習 ' + completedCount + ' / ' + activities.length + ' 項技能')}</span>
          </header>
          <ol role="list">
            {activities.map(({ type, label, labelZh, detail, detailZh }, index) => {
              const title = type === 'reading' ? reading.title : TASKS[type][0].title
              const done = completedToday.has(type)
              const action = type === 'reading' && !first
                ? completed ? t('Review', '回看') : t('Continue', '繼續')
                : done ? t('Practise again', '再練習') : t('Start', '開始')
              return <li key={type}>
                <span className="home-step-number" aria-hidden="true">{index + 1}</span>
                <div>
                  <strong>{t(label, labelZh)} · <span lang="en">{title}</span></strong>
                  <p>{done ? t('You practised ' + type + ' today.', '今天已練習' + labelZh + '。')
                    : type === 'reading' && progress ? progress : t(detail, detailZh)}</p>
                </div>
                <button type="button" disabled={busy} onClick={() => start(type)}
                  aria-label={action + ' · ' + t(label, labelZh) + ' · ' + title}>{action}</button>
              </li>
            })}
          </ol>
        </section>
        <section className="home-practice">
          <div><h2>{t('More practice', '更多練習')}</h2>
            <PageLink href="#practice">{t('School practice, languages and games', '學校練習、語言與遊戲')}</PageLink>
          </div>
          <PageLink href="#practice/school"><strong>{t(practiceActivities.school.title, '校本練習')}</strong>
            {t(practiceActivities.school.activity, '尋找線索')}</PageLink>
          <PageLink href="#practice/dse"><strong>{t(practiceActivities.dse.title, '文憑試技巧練習')}</strong>
            {t(practiceActivities.dse.activity, '閱讀短通告')}</PageLink>
        </section>
        <div className="home-extras">
          {onMaterials && <section>
            <h2>{t('Work from school', '學校功課')}</h2>
            <p>{t('Bring a worksheet or a page from class into the reader.', '在閱讀器開啟工作紙或課堂教材。')}</p>
            <button type="button" disabled={busy} onClick={onMaterials}>{t('Use my schoolwork', '使用我的功課')}</button>
          </section>}
          <section className="home-journal">
            <h2>{t('Topic of the day', '每日話題')}</h2>
            <p>{t(personalTasks.journal.prompt, '寫下今天留意到的一個小細節，告訴未來的自己為甚麼它對你很重要。')}</p>
            <PageLink href={'#write/task/journal/' + resumeWriting(personalWritingKey('journal'))}>{t('Daily writing topic', '每日寫作題目')}</PageLink>
          </section>
          <section className="home-games">
            <h2>{t('Play and practise', '遊戲與練習')}</h2>
            <p>{t(practiceActivities.game.activity, '組合詞語並運用')}</p>
            <PageLink href="#practice/game">{t(practiceActivities.game.title, '拼字遊戲')}</PageLink>
            {duePack && <PageLink href={'#words/' + duePack.id}>{t('Review words due today', '複習今天到期的詞語')} · <span lang="en">{duePack.title}</span></PageLink>}
          </section>
        </div>
        <section className="home-check">
          <h2>{t('Find your starting point', '找出你的起點')}</h2>
          <p>{t('Choose a short check in reading, words, writing or speaking.', '選一項閱讀、詞語、寫作或口語小練習。')}</p>
          <PageLink href="#check">{t('Starting check', '起點評估')}</PageLink>
        </section>
      </main>
    </div>
  )
}
