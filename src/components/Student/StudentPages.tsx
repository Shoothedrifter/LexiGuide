import { useEffect, useRef, useState } from 'react'
import { TASKS, type TaskType } from '../../../shared/tasks'
import { existingAttempt, lastReadingPosition, recentLesson, rememberReadingPosition, request, type Reading } from '../EvidenceReading/reading-api'
import { WritingCatalogue } from '../Writing/WritingCatalogue'
import { WordPacks } from '../Words/WordPacks'
import { cityLesson, readingLessons, type ReadingLesson } from '../../lib/reading-lessons'
import { useLocale } from '../../lib/locale'
import { navigate } from '../../lib/student-navigation'
import { PageLink } from './StudentNav'
import { FreeCard, FreeCover, freeBookInfo } from './FreeReading'
import { freeReadings, type FreeReading } from '../../lib/free-readings'
import { BookCover } from '../EvidenceReading/BookCover'
import './reading-shelf.css'

const filterNames: Record<string, [string, string]> = {
  friendship: ['City stories', '城市故事'], gardening: ['School and nature', '校園與自然'],
  weather: ['Weather', '天氣'], market: ['Markets', '市集'], neighbourhood: ['Neighbourhood', '社區'],
  school: ['School', '學校'], travel: ['Travel', '旅遊'], music: ['Music', '音樂'], cycling: ['Cycling', '單車'],
  wildlife: ['Wildlife', '野生動物'], design: ['Design', '設計'], family: ['Family', '家庭'],
  story: ['Story', '故事'], report: ['Report', '報道'], notice: ['Notice', '通告'], diary: ['Diary', '日記'], feature: ['Feature', '專題'],
  short: ['Under 100 words', '少於 100 詞'], medium: ['100–199 words', '100–199 詞'], long: ['200+ words', '200 詞以上'],
  free: ['Free reading', '自主閱讀'], guided: ['Guided reading', '引導閱讀'],
  new: ['Not started', '未開始'], started: ['In progress', '閱讀中'], done: ['Completed', '已完成'],
}
function bookInfo(lesson: ReadingLesson) {
  const words = lesson.wordCount ?? lesson.content.trim().split(/\s+/).length
  const attempt = existingAttempt(lesson)
  const position = lastReadingPosition(attempt)
  return { lesson, words, kind: 'guided', topic: lesson.topic, genre: lesson.genre, grade: lesson.grade,
    length: words < 100 ? 'short' : words < 200 ? 'medium' : 'long',
    progress: !attempt ? 'new' : position?.stage === 'done' ? 'done' : 'started' }
}

function rememberShelf(href: string) {
  history.replaceState({ ...history.state, shelfOrigin: href, shelfScroll: window.scrollY }, '')
}

function Cover({ lesson }: { lesson: ReadingLesson | FreeReading }) {
  return 'pack' in lesson ? <BookCover lesson={lesson} /> : <FreeCover book={lesson} />
}

type FilterKey = 'kind' | 'topic' | 'grade' | 'genre' | 'length' | 'progress'
type Filters = Partial<Record<FilterKey | 'query', string>>

export function ReadingShelf({ progress = false, materials }: { progress?: boolean; materials?: boolean }) {
  const { t } = useLocale()
  const [filters, setFilters] = useState<Filters>(() => history.state?.shelfFilters ?? {})
  useEffect(() => {
    if (progress) return
    const origin = history.state?.shelfOrigin
    const link = origin === 'featured' ? document.querySelector<HTMLElement>('.shelf-pick a') :
      origin === 'surprise' ? document.querySelector<HTMLElement>('[data-shelf-random]') : null
    if (link) {
      link.focus({ preventScroll: true })
      window.scrollTo(0, history.state.shelfScroll ?? 0)
    }
  }, [progress])
  if (progress) return <>{readingLessons.map(lesson => <ReadingCard key={lesson.pack} lesson={lesson} progress />)}</>
  const books = [...readingLessons.map(bookInfo), ...freeReadings.map(freeBookInfo)]
  const query = filters.query?.trim().toLowerCase()
  const results = books.filter(book => (!query || [book.lesson.title, book.lesson.description, book.lesson.descriptionZh]
    .some(value => value.toLowerCase().includes(query))) &&
    (Object.keys(filters) as (keyof Filters)[]).every(key => key === 'query' || !filters[key] || filters[key] === book[key]))
  const recent = recentLesson()
  const featured = results.find(book => 'pack' in book.lesson && book.lesson.pack === recent.pack) ?? results[0]
  function update(next: Filters) {
    history.replaceState({ ...history.state, shelfFilters: next, shelfOrigin: null }, '')
    setFilters(next)
  }
  function group(key: FilterKey, title: string) {
    const values = [...new Set(books.map(book => book[key]).filter((x): x is string => !!x))]
    if (!values.length) return
    const options = key === 'grade' ? values.sort() : values
    return <fieldset><legend>{title}</legend><div className="shelf-choices">
      {['', ...options].map(value => {
        const sample = key === 'topic' && value && books.find(book => book.topic === value)
        return <button type="button" key={value} aria-pressed={(filters[key] ?? '') === value}
          onClick={() => update({ ...filters, [key]: value })}>
          {sample && <Cover lesson={sample.lesson} />}
          {value ? filterNames[value] ? t(...filterNames[value]) : value : t('All', '全部')}
        </button>
      })}
    </div></fieldset>
  }
  return <>
    {featured && <div className="shelf-pick">
      <Cover lesson={featured.lesson} />
      <div><span>{featured.progress === 'started' ? t('Pick up where you left off', '接着上次的進度')
        : featured.progress === 'done' ? t('Read again', '重溫故事') : t('From your bookshelf', '書架精選')}</span>
        <h2 lang="en">{featured.lesson.title}</h2>
        <p>{t(featured.lesson.description, featured.lesson.descriptionZh)}</p>
      </div>
      <PageLink href={featured.lesson.reader} onClick={() => rememberShelf('featured')}
        className="shelf-action">{featured.progress === 'started' ? t('Resume', '繼續')
          : featured.progress === 'done' ? t('Review', '回看') : t('Read now', '立即閱讀')}</PageLink>
    </div>}
    <div className="shelf-heading">
      <div><h1>{t('Read', '閱讀')}</h1><p>{t('Practise with guidance or read on your own.', '選擇引導練習，或自己細讀一篇文章。')}</p></div>
      <div className="shelf-choices">
        <button type="button" disabled={!results.length} onClick={() => {
          const book = results[Math.floor(Math.random() * results.length)]
          rememberShelf('surprise')
          navigate(book.lesson.preview)
        }} data-shelf-random>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
            <rect x="3" y="3" width="18" height="18" rx="3" /><path d="M7 8h2m6 0h2m-6 4h2m-6 4h2m6 0h2" />
          </svg>{t('Surprise me', '隨機選一篇')}
        </button>
        {materials && <PageLink href="#materials">{t('My materials', '我的材料')}</PageLink>}
      </div>
    </div>
    <div className="shelf-filters">
      <div className="shelf-pair shelf-search">
        {group('kind', t('Reading mode', '閱讀方式'))}
        <label>{t('Search the library', '搜尋文庫')}
          <input type="search" value={filters.query ?? ''} maxLength={100} placeholder={t('Title or description', '標題或簡介')}
            onChange={event => update({ ...filters, query: event.target.value })} />
        </label>
      </div>
      {group('topic', t('Topic', '主題'))}
      <div className="shelf-pair">{group('grade', t('School year', '年級'))}{group('progress', t('Reading progress', '閱讀進度'))}</div>
      <details open={!!(filters.genre || filters.length)}><summary>{t('More choices: type and length', '更多選擇 · 文類及篇幅')}</summary>
        <div className="shelf-pair">{group('genre', t('Type', '文類'))}{group('length', t('Length', '篇幅'))}</div>
      </details>
    </div>
    <div className="shelf-count"><strong role="status">{t(results.length + (results.length === 1 ? ' reading' : ' readings'), '共 ' + results.length + ' 篇')}</strong>
      <button type="button" disabled={!Object.values(filters).some(Boolean)} onClick={() => update({})}>{t('Clear filters', '清除篩選')}</button></div>
    {!results.length && <p>{t('No readings match these choices. Try clearing your filters.', '暫時沒有符合條件的文章。請清除篩選再試。')}</p>}
    <div className="shelf-grid">{results.map(({ lesson }) => 'pack' in lesson
      ? <ReadingCard key={lesson.pack} lesson={lesson} progress={false} />
      : <FreeCard key={lesson.reader} book={lesson} label={t(...filterNames[lesson.genre])} remember={rememberShelf} />)}</div>
  </>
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
  const cardLinks = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!progress && [lesson.preview, lesson.reader].includes(history.state?.shelfOrigin)) {
      cardLinks.current?.querySelector<HTMLAnchorElement>('a[href="' + history.state.shelfOrigin + '"]')?.focus({ preventScroll: true })
      window.scrollTo(0, history.state.shelfScroll ?? 0)
    }
  }, [progress, lesson])
  const completed = reading?.stage === 'done'
  const state = reading?.checking ? t('Independent question · On the Ferry', '獨立題 · On the Ferry')
    : completed ? t('Reading complete', '閱讀完成') : reading ? t(
      'Question ' + (reading.index + 1) + ' of ' + reading.total, '問題 ' + (reading.index + 1) + ' / ' + reading.total) : ''
  const guidance = attempt ? t('Open this reading to see your progress.', '開啟這篇閱讀，查看進度。')
    : t('Your reading progress will appear here.', '你的閱讀進度會在這裏顯示。')
  const { words, grade, genre } = bookInfo(lesson)
  return <section aria-label={lesson.title} className={progress ? 'card' : 'shelf-book'}>
    {!progress && <><BookCover lesson={lesson} /><small>{[grade, genre && (filterNames[genre] ? t(...filterNames[genre]) : genre),
      words + t(' words', ' 詞'), lesson.minutes && lesson.minutes + t(' min', ' 分鐘')].filter(Boolean).join(' · ')}</small></>}
    <h2 lang="en">{lesson.title}</h2>
    <p>{state || (progress ? guidance : t(lesson.description, lesson.descriptionZh))}</p>
    {progress && reading?.check && lesson.pack === cityLesson.pack && <p>{t('Independent check', '獨立練習')} · {reading.check.denominator
      ? reading.check.numerator + ' / ' + reading.check.denominator : t('No scored attempt', '尚無計分紀錄')}</p>}
    <div ref={cardLinks} className={progress ? undefined : 'shelf-links'}>
      {!progress && <PageLink href={lesson.preview} onClick={() => rememberShelf(lesson.preview)}>{t('Read first', '先讀故事')}</PageLink>}
      <PageLink className={progress ? 'btn-secondary' : 'shelf-action'} href={lesson.reader} onClick={() => { if (!progress) rememberShelf(lesson.reader) }}>
        {completed ? t('View completed reading', '回看已完成的閱讀') : attempt ? t('Continue reading', '繼續閱讀') : t('Start reading', '開始閱讀')}
      </PageLink>
    </div>
  </section>
}

interface PageProps {
  materials?: boolean
  page: 'Read' | 'Write' | 'Words'
  activeType: TaskType | null
}

export function StudentPages({ page, activeType, materials }: PageProps) {
  const { t } = useLocale()
  const task = page === 'Write' ? TASKS.writing[0] : TASKS.vocabulary[0]
  const resume = activeType === task.type
  if (page === 'Read') return <main className="student-home"><div className="portal-content reading-shelf"><ReadingShelf materials={materials} /></div></main>
  return <main className="student-home"><div className="portal-content study-page">
    {page === 'Write' ? <WritingCatalogue /> : <WordPacks route="#words" />}
    <section className="study-extra">
      <div><small>{t('Guided practice', '引導練習')}</small>
        <h2 lang="en">{task.title}</h2><p lang="en">{task.content}</p></div>
      <PageLink className="study-button" href={resume ? '#session' : page === 'Write' ? '#write/goal' : '#words/goal'}>
        {resume ? t('Continue ', '繼續') + task.title : page === 'Write' ? t('Open writing task', '開啟寫作任務') : t('Open word practice', '開啟詞彙練習')}
      </PageLink>
    </section>
  </div></main>
}
