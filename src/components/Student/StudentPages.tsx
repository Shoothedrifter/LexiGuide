import { useEffect, useRef, useState } from 'react'
import { TASKS, type TaskType } from '../../../shared/tasks'
import { existingAttempt, lastReadingPosition, rememberReadingPosition, request, type Reading } from '../EvidenceReading/reading-api'
import { personalTasks } from '../../lib/writing-tasks'
import { personalWritingKey, resumeWriting } from '../Writing/WritingStudio'
import { WordPacks } from '../Words/WordPacks'
import { cityLesson, readingLessons, type ReadingLesson } from '../../lib/reading-lessons'
import { useLocale } from '../../lib/locale'
import { PageLink } from './StudentNav'

export function ReadingShelf({ progress = false }: { progress?: boolean }) {
  return <>{readingLessons.map(lesson => <ReadingCard key={lesson.pack} lesson={lesson} progress={progress} />)}</>
}

function ReadingCard({ lesson, progress }: { lesson: ReadingLesson; progress: boolean }) {
  const { t } = useLocale()
  const attempt = existingAttempt(lesson)
  const [reading, setReading] = useState(() => lastReadingPosition(attempt))
  useEffect(() => {
    setReading(lastReadingPosition(attempt))
    if (!attempt) return
    const controller = new AbortController()
    const refresh = () => setReading(lastReadingPosition(attempt))
    window.addEventListener('storage', refresh)
    const saved = lastReadingPosition(attempt)
    if (!saved || (progress && !saved.check)) {
      // Older local attempts predate the progress card. Recover once from the server.
      request<Reading>('open', { attempt, pack: lesson.pack }, controller.signal).then(view => {
        if (!controller.signal.aborted) { rememberReadingPosition(attempt, view); refresh() }
      }).catch(() => {})
    }
    return () => { controller.abort(); window.removeEventListener('storage', refresh) }
  }, [attempt, progress, lesson])
  const previewLink = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!progress && history.state?.shelfOrigin === lesson.preview) {
      previewLink.current?.querySelector('a')?.focus({ preventScroll: true })
      window.scrollTo(0, history.state.shelfScroll ?? 0)
    }
  }, [progress, lesson])
  const completed = reading?.stage === 'done'
  const state = reading?.checking ? t('Independent question · On the Ferry', '獨立題 · On the Ferry')
    : completed ? t('Reading complete', '閱讀完成') : reading ? t(
      'Question ' + (reading.index + 1) + ' of ' + reading.total, '問題 ' + (reading.index + 1) + ' / ' + reading.total) : ''
  const guidance = attempt ? t('Open this reading to see your progress.', '開啟這篇閱讀，查看進度。')
    : t('Your reading progress will appear here.', '你的閱讀進度會在這裏顯示。')
  return <section aria-label={lesson.title} className={progress ? 'card' : 'portal-card'}>
    <h2 lang="en">{lesson.title}</h2>
    <p>{state || (progress ? guidance : t(lesson.description, lesson.descriptionZh))}</p>
    {progress && reading?.check && lesson.pack === cityLesson.pack && <p>{t('Independent check', '獨立練習')} · {reading.check.denominator
      ? reading.check.numerator + ' / ' + reading.check.denominator : t('No scored attempt', '尚無計分紀錄')}</p>}
    {!progress && <div ref={previewLink}><PageLink href={lesson.preview} className="student-primary" onClick={() => {
      history.replaceState({ ...history.state, shelfOrigin: lesson.preview, shelfScroll: window.scrollY }, '')
    }}>{t('Read first', '先讀故事')}</PageLink></div>}
    <PageLink className={progress ? 'btn-secondary' : 'student-primary'} href={lesson.reader}>{completed ? t('View completed reading', '回看已完成的閱讀')
      : attempt ? t('Continue reading', '繼續閱讀') : t('Start reading', '開始閱讀')}</PageLink>
  </section>
}

interface PageProps {
  page: 'Read' | 'Write' | 'Words'
  activeType: TaskType | null
}

export function StudentPages({ page, activeType }: PageProps) {
  const { t } = useLocale()
  const task = page === 'Write' ? TASKS.writing[0] : TASKS.vocabulary[0]
  const resume = activeType === task.type
  return <main className="student-home"><div className="portal-content">
    <h1>{t(page, { Read: '閱讀', Write: '寫作', Words: '詞彙' }[page])}</h1>
    {page === 'Write' && <section className="portal-card"><h2>{t('Writing tasks', '寫作任務')}</h2>
      {Object.entries(personalTasks).map(([id, task]) => <p key={id}><PageLink href={'#write/task/' + id + '/' + resumeWriting(personalWritingKey(id))}>
        {localStorage.getItem(personalWritingKey(id)) ? t('Continue composing', '繼續寫作') : t('Compose', '開始寫作')} · {task.title}{id === 'email' && t(' (short email)', '（短電郵）')}
      </PageLink></p>)}
    </section>}
    {page === 'Words' && <WordPacks route="#words" />}
    {page === 'Read' ? <ReadingShelf /> : <section className="portal-card">
      <h2 lang="en">{task.title}</h2><p lang="en">{task.content}</p>
      <PageLink className="student-primary" href={resume ? '#session' : page === 'Write' ? '#write/goal' : '#words/goal'}>
        {resume ? t('Continue ', '繼續') + task.title : page === 'Write' ? t('Open writing task', '開啟寫作任務') : t('Open word practice', '開啟詞彙練習')}
      </PageLink>
    </section>}
  </div></main>
}
