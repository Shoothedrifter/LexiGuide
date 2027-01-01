import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { FreeReading } from '../../lib/free-readings'
import { workOwner } from '../../lib/learner-work'
import { useLocale } from '../../lib/locale'
import { backTo } from '../../lib/student-navigation'
import { loadSettings } from '../../lib/store'
import { useTTS } from '../../hooks/useTTS'
import { PageLink } from './StudentNav'

type Bookmark = { answer?: number; done?: boolean }
function key(book: FreeReading) { return 'lexiguide.free-reading.' + workOwner() + '.' + book.id }
function load(book: FreeReading): Bookmark | null {
  try { return JSON.parse(localStorage.getItem(key(book)) ?? 'null') }
  catch { return null }
}
export function freeBookInfo(lesson: FreeReading) {
  const saved = load(lesson)
  return { lesson, words: lesson.words, topic: lesson.topic, genre: lesson.genre, grade: lesson.grade,
    length: lesson.words < 100 ? 'short' : lesson.words < 200 ? 'medium' : 'long', kind: 'free',
    progress: saved?.done ? 'done' : saved ? 'started' : 'new' }
}

export function FreeCover({ book }: { book: FreeReading }) {
  const { id, topic } = book
  const night = ['lantern', 'dusk', 'rhythm', 'window'].includes(id)
  const paper = '#fff2cc', gold = '#ffc84a', green = '#265e54', ink = '#213736', red = '#d96244'
  return <svg aria-hidden="true" className="book-cover" width="100%" viewBox="0 0 190 112" fill="none">
    <rect width="190" height="112" rx="9" fill={night ? '#203d43' : topic === 'market' ? '#efcbae' : '#d4e8da'} />
    <circle cx={night ? 151 : 41} cy="29" r="16" fill={night ? paper : gold} />
    <path fill={night ? '#46635d' : '#8db8a3'} d="M0 78Q36 26 84 64T190 47V96H0Z"/>
    <path fill={green} d="M0 85Q67 57 113 75T190 67V103Q190 112 181 112H9Q0 112 0 103Z"/>
    {id === 'lantern' ? <>
      <path d="M0 9Q65 36 190 9M94 21V36" stroke={paper} strokeWidth="2"/>
      {[30,94,155].map((x,i)=><g key={x} transform={'translate('+x+' '+[40,57,41][i]+') scale('+(i===1?1:.64)+')'}>
        <path d="M0 -30V32" stroke={gold} strokeWidth="4"/><ellipse rx="23" ry="20" fill={i===1?gold:red}/>
        <ellipse rx="11" ry="20" stroke={paper} strokeWidth="2"/><path d="M-11 -19H11M-11 19H11" stroke={ink} strokeWidth="5"/>
      </g>)}</> : topic === 'travel' ? <>
      <path d="M0 78H190V102Q190 112 181 112H9Q0 112 0 102Z" fill="#43868d"/>
      <path fill={gold} d="M36 70H153L132 89H52Z"/><path fill={paper} d="M57 69V46H71V34H119V46H135V69Z"/>
      <path stroke={ink} strokeWidth="8" strokeDasharray="10 5" d="M65 56H130"/>
      <path d="M100 34V12L127 20L100 27Z" fill={id==='pier'?'#3059a3':red}/></> : topic === 'music' ? <>
      <path d="M72 77V36L124 24V67M73 46L124 34" stroke={gold} strokeWidth="6"/>
      <ellipse cx="60" cy="77" rx="15" ry="10" fill={gold}/><ellipse cx="112" cy="67" rx="15" ry="10" fill={gold}/>
      {id==='rhythm' && <path d="M24 17l-6 13m30-4-6 13m117 18-6 13m19 8-6 13M22 60l-6 13" stroke="#a1d7d5" strokeWidth="3"/>}</> :
      topic==='market' ? <>
        <path d="M38 58H152L142 94H48Z" fill="#b58052"/><path d="M44 72H146M47 84H143" stroke="#f0bc7a" strokeWidth="6"/>
        {[66,96,126].map((x,i)=><g key={x} transform={'translate('+x+' '+(i===1?36:43)+')'}><circle r="16" fill={id==='pears'?gold:red}/>
          <path d="M0-13q-4-16 14-13Q10-14 0-13" fill={green}/></g>)}</> :
      id==='dusk' ? <path d="M30 40Q65 24 88 48L87 37L96 44L105 37L103 50Q133 29 161 44Q138 48 138 66Q115 60 96 82Q77 59 57 66Q57 50 30 40" fill="#101e30"/> :
      id==='chairs' ? <><rect x="65" y="16" width="62" height="76" rx="9" fill={red}/><path d="M72 32H120M72 55H120" stroke={paper} strokeWidth="14"/>
        <path d="M77 81H87M106 81H116" stroke={gold} strokeWidth="7"/></> : <>
        <path d="M90 88V42M101 88V33" stroke={ink} strokeWidth="4"/>
        <path d="M89 61Q49 64 48 28Q85 24 89 61M101 49Q105 13 141 19Q138 52 101 49" fill={green}/>
        <path d="M66 66H125L116 98H74Z" fill={id==='shadow'?gold:red}/></>}
  </svg>
}

export function FreeReader({ book, preview }: { book: FreeReading; preview: boolean }) {
  const { t } = useLocale()
  const [mark, setMark] = useState(() => load(book))
  const [intro, setIntro] = useState(preview && !mark)
  const [error, warn] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const settings = loadSettings()
  const { playback, speak, stop } = useTTS({ enabled: settings.ttsEnabled, rate: settings.ttsSpeed,
    engine: settings.ttsEngine, voice: settings.ttsVoice })
  const back = () => backTo('#read')
  useLayoutEffect(() => { heading.current?.focus(); window.scrollTo(0,0) }, [intro])
  const save = useCallback((next: Bookmark) => {
    setMark(next)
    try { localStorage.setItem(key(book), JSON.stringify(next)); warn(false); return true }
    catch { warn(true); return false }
  }, [book])
  useLayoutEffect(() => {
    if (!intro && !mark) save({})
  }, [intro, mark, save])
  const correct = mark?.answer === book.answer
  return <main className="student-home free-reader">
    <button onClick={back}>← {t('Back to Read', '返回閱讀')}</button>
    <p className="free-meta">{t('Free reading · Personal only', '自主閱讀 · 只供個人使用')} · {book.grade} · {book.words} {t('words', '詞')}</p>
    <h1 ref={heading} tabIndex={-1} lang="en">{book.title}</h1>
    {intro ? <div className="free-intro">
      <FreeCover book={book} />
      <div><h2>{t('Before you read', '閱讀之前')}</h2><p>{t(book.description, book.descriptionZh)}</p>
        <p>{t('Look for a clue as you read. The self-check stays in this browser and does not count towards school results.',
          '閱讀時留意線索。自測只儲存在這個瀏覽器，不會計入學校成績。')}</p>
        <button className="free-primary" onClick={() => setIntro(false)}>{t('Read the story', '開始閱讀')}</button></div>
    </div> : <div className="free-columns">
      <article>
        {settings.ttsEnabled && <button onClick={() => playback ? stop() :
          speak({ target: { kind: 'task', id: book.id }, text: book.paragraphs.join(' '), localSpeechOnly: true, lang: 'en' })}>
          {playback ? t('Stop listening', '停止聆聽') : t('Listen', '聆聽')}</button>}
        {playback?.phase === 'unavailable' && <p role="status">{t('Audio unavailable on this device.', '這部裝置未能播放語音。')}</p>}
        {book.paragraphs.map((text,i) => <p lang="en" key={i} data-highlight={mark?.answer != null && i === book.clue}>{text}</p>)}
      </article>
      <section><h2>{t('A quick self-check', '閱讀自測')}</h2>
        <p lang="en">{book.ask}</p>
        {book.choices.map((option,i) => <button key={option} lang="en" aria-pressed={mark?.answer === i} onClick={() => save({ ...mark, answer:i })}>{option}</button>)}
        {mark?.answer != null && <p role="status">{correct ? t('You found the clue.', '你找到了線索。') :
          t('Look at the highlighted paragraph and try again.', '再看看標示的段落，然後重試。')}</p>}
        <button className="free-primary" onClick={() => { if (save({ ...mark, done:true })) back() }}>{t('Mark as read', '標記為已讀')}</button>
        <p className="free-meta">{t('Personal practice. No grade or teacher submission.', '這是個人自測，不計分也不會交給老師。')}</p>
      </section>
    </div>}
    {error && <p role="alert">{t('Could not save on this device. You can keep reading.', '此裝置未能儲存。你可以繼續閱讀。')}</p>}
  </main>
}

export function FreeCard({ book, label, remember }: { book: FreeReading; label: string; remember: (href:string) => void }) {
  const { t } = useLocale()
  const saved = load(book)
  const links = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const origin = history.state?.shelfOrigin
    if (origin === book.reader || origin === book.preview) {
      const target = origin === book.preview && saved ? book.reader : origin
      links.current?.querySelector<HTMLAnchorElement>('a[href="' + target + '"]')?.focus({ preventScroll:true })
      window.scrollTo(0, history.state.shelfScroll ?? 0)
    }
  }, [book])
  return <section aria-label={book.title} className="shelf-book">
    <FreeCover book={book}/>
    <small>{book.grade} · {label} · {book.words} {t('words', '詞')} · {t('Free reading', '自主閱讀')}</small>
    <h2 lang="en">{book.title}</h2>
    <p>{t(book.description, book.descriptionZh)}</p>
    <div ref={links} className="shelf-links">
      {!saved && <PageLink href={book.preview} onClick={() => remember(book.preview)}>{t('Read first', '先讀故事')}</PageLink>}
      <PageLink className="shelf-action" href={book.reader} onClick={() => remember(book.reader)}>
        {saved?.done ? t('Read again', '重溫文章') : saved ? t('Continue', '繼續') : t('Open text', '打開文章')}</PageLink>
    </div>
  </section>
}
