import type { ReactNode } from 'react'
import { TASKS, type TaskType } from '../../../shared/tasks'
import { useLocale } from '../../lib/locale'
import { loadSessions, type Student } from '../../lib/store'
import { activityRoute, navigate } from '../../lib/student-navigation'
import { PageLink } from '../Student/StudentNav'
import { loadPacks, dayAfter } from '../../lib/word-packs'
import { personalWritingKey, resumeWriting } from '../Writing/WritingStudio'
import { readingLessons } from '../../lib/reading-lessons'
import { existingAttempt, lastReadingPosition, lastCompletion, recentLesson, readingShortcutLabel } from '../EvidenceReading/reading-api'
import './student-home.css'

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

const icons = {
  reading: 'M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1zm0 0v14',
  writing: 'm4 16-1 5 5-1L21 7l-4-4zm9-9 4 4',
  vocabulary: 'M5 3h14v18l-7-5-7 5z',
} as const

function Icon({ name }: { name: keyof typeof icons }) {
  return <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={icons[name]} /></svg>
}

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

  return (
    <div className="student-home" id="student-home">
      <main className="portal-content student-content">
        {status}
        <div className="student-dateline">
          <span>{t('English practice', '英語練習')}</span>
          <span>
            {today.toLocaleDateString(t('en-GB', 'zh-HK'), { weekday: 'long', day: 'numeric', month: 'long' })}
          </span>
        </div>
        <section className="student-feature" aria-labelledby="reading-title">
          <div>
            <p className="student-eyebrow">{student ? t('Hello, ' + student.name + '.', student.name + '，你好！') : t('Today’s reading', '今天的閱讀')}</p>
            <h1 id="reading-title" lang="en">{reading.title}</h1>
            <p>{t(reading.description, reading.descriptionZh)}</p>
            <p className="reading-origin">{why}</p>
            <button className="student-primary" type="button" disabled={busy} onClick={() => start('reading')}>{shortcut} <span aria-hidden="true">→</span></button>
          </div>
          <blockquote lang="en"><span aria-hidden="true">“</span>{reading.content.split('\n')[0]}</blockquote>
        </section>
        <section className="student-plan" aria-labelledby="plan-title">
          <div className="student-section-head">
            <h2 id="plan-title">{t('Your plan for today', '今天的學習計劃')}</h2>
            <span>{t(completedCount + ' of ' + activities.length + ' skills practised', '已練習 ' + completedCount + ' / ' + activities.length + ' 項技能')}</span>
          </div>
          <ul>
            {activities.map(({ type, label, labelZh, detail, detailZh }) => (
              <li key={type}>
                <span className={'student-tile tile-' + type}><Icon name={type} /></span>
                <div><strong lang="en">{(type === 'reading' ? reading.title : TASKS[type][0].title)}</strong><p>{completedToday.has(type) ? t('You practised ' + type + ' today.', '今天已練習' + labelZh + '。') : t(detail, detailZh)}</p></div>
                <button type="button" disabled={busy} onClick={() => start(type)} aria-label={t(label + ': ', labelZh + ' · ') + (type === 'reading' ? reading.title : TASKS[type][0].title)}>
                  {t('Start', '開始')} <span aria-hidden="true">↗</span>
                </button>
              </li>
            ))}
          </ul>
          <button className="student-text-button" type="button" disabled={busy} onClick={() => start('all')}>{t('See all activities →', '查看所有活動 →')}</button>
        </section>
        <section className="student-schoolwork"><div><h2>{t('More practice', '更多練習')}</h2>
          <p>{t('Choose a short exercise or write about something you noticed today.', '選一個短練習，或寫下今天留意到的事。')}</p></div>
          <div className="portal-actions"><PageLink href="#practice">{t('School practice, languages and games', '學校練習、語言與遊戲')}</PageLink>
            <PageLink href={'#write/task/journal/' + resumeWriting(personalWritingKey('journal'))}>{t('Daily writing topic', '每日寫作題目')}</PageLink><PageLink href="#check">{t('Starting check', '起點評估')}</PageLink></div>
        </section>
        {duePack && <p><PageLink href={'#words/' + duePack.id}>{t('Review words due today', '複習今天到期的詞語')} · <span lang="en">{duePack.title}</span></PageLink></p>}
        {onMaterials && <section className="student-schoolwork">
          <div><h2>{t('Work from school', '學校功課')}</h2><p>{t('Bring a worksheet or a page from class into the reader.', '在閱讀器開啟工作紙或課堂教材。')}</p></div>
          <button type="button" disabled={busy} onClick={onMaterials}>{t('Use my schoolwork', '使用我的功課')}</button>
        </section>}
      </main>
    </div>
  )
}
