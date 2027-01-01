import { useLayoutEffect, useRef, useState } from 'react'
import type { Copy, Lang } from '../EvidenceReading/reading-api'
import { HelpAudio } from '../Settings/HelpAudio'
import { useFamilyRelease } from './FamilyRelease'

export type ReadingItem = {
  title: string; version: number; submitted?: string
  example: { number: number; question: Copy; prompt: Copy } | null
  words: { term: string; meaning: Copy }[]
  suggestion: Copy | null
}
type WritingItem = {
  version: number; rubricVersion: number; subject: string; final: string
  task: { title: string; audience: string; points: string[]; dimensions: { id: string; name: string; max: number; description: string }[] }
  feedback: { lines: { id: string; score: number; comment: string }[]; strength: string; nextStep: string } | null
}
export type WorkInquiry = { learnerId: string; version: number; classId?: string; threadId?: string } & (
  { kind: 'reading'; releaseTag?: string } | { kind: 'writing'; workId: string }
)
export type WritingDesk = { userId: string; works: { id: string; learnerId: string; versions: WritingItem[] }[] }
type Props = { lang: Lang; items: ReadingItem[]; learner: string; writingUser?: string; releaseTag?: string; onAsk?: (inquiry: WorkInquiry) => void }
export type FamilyWorkView = 'latest' | 'catalogue' | 'words'
type Entry = ReadingItem | WritingItem

function Reading({ item, lang, preview }: { item: ReadingItem; lang: Lang; preview?: boolean }) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  return <article className="family-item">
    <header>
      <small>{t('Reading', '閱讀')} · {t('Shared version', '分享版本')} {item.version}
        {item.submitted && <> · {t('Submitted', '提交日期')} <time>{item.submitted}</time></>}</small>
      <h4>{item.title}</h4>
    </header>
    <div className="family-examples">
      {item.example && <div>
        <strong>{t('Question', '例題')} {item.example.number}</strong>
        <p>{item.example.question[lang]}</p>
        <strong>{t('Another way to ask', '換個方式問')}</strong>
        <p>{item.example.prompt[lang]}</p>
      </div>}
      {item.words.length > 0 && <div>
        <strong>{t('Story words', '故事詞語')}</strong>
        <dl>{item.words.map((word, i) => <div key={i}>
          <dt lang="en">{word.term}</dt><dd>{word.meaning[lang]}</dd>
        </div>)}</dl>
      </div>}
      {!item.words.length && !item.example && <p>{t('No question or word list was included in this version.',
        '這個分享版本沒有附上例題或詞單。')}</p>}
    </div>
    {!preview && item.suggestion && <div className="family-activity">
      <strong>{t('An activity from school', '老師建議的活動')}</strong>
      <p>{item.suggestion[lang]}</p>
    </div>}
  </article>
}

function Writing({ item, lang }: { item: WritingItem; lang: Lang }) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const { task, feedback } = item
  return <article className="family-item family-writing">
    <header>
      <small>{t('Writing', '寫作')} · {t('Shared version', '分享版本')} {item.version} · {t('Rubric', '評分準則')} v{item.rubricVersion}</small>
      <h4 lang="en">{task.title}</h4>
    </header>
    <div className="family-examples">
      <div>
        <strong>{t('The task', '題目要求')} · <span lang="en">{task.audience}</span></strong>
        <ul lang="en">{task.points.map((point, i) => <li key={i}>{point}</li>)}</ul>
      </div>
      <div lang="en">
        {item.subject && <strong>{item.subject}</strong>}
        <p>{item.final}</p>
      </div>
    </div>
    <h4>{t('Rubric', '評分準則')} v{item.rubricVersion}</h4>
    <div className="family-criteria">{task.dimensions.map(d => {
      const line = feedback?.lines.find(value => value.id === d.id)
      return <div key={d.id}>
        <strong lang="en">{d.name}</strong>
        <span>{line ? line.score + ' / ' + d.max : t('Maximum', '滿分') + ' ' + d.max}</span>
        <p lang="en">{d.description}</p>
        {line && <p>{line.comment}</p>}
      </div>
    })}</div>
    {feedback ? <div className="family-activity">
      <strong>{t('One strength', '一項優點')}</strong><p>{feedback.strength}</p>
      <strong>{t('One next step', '下一步')}</strong><p>{feedback.nextStep}</p>
    </div> : <p>{t('No feedback shared with this version.', '這個版本沒有附上評語。')}</p>}
  </article>
}

function Words({ items, lang }: Pick<Props, 'items' | 'lang'>) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const [search, setSearch] = useState('')
  const words = items.flatMap(item => item.words.map(word => ({ word, item })))
  const query = search.trim().toLowerCase()
  const matches = words.filter(({ word, item }) =>
    [word.term, word.meaning.en, word.meaning.zh, item.title].some(text => text.toLowerCase().includes(query)))
  return <div className="family-words">
    <h4>{t('Story words', '故事詞語')} · {words.length}</h4>
    <label>{t('Search by word, meaning or story', '搜尋詞語、意思或故事')}
      <input type="search" value={search} onChange={e => setSearch(e.target.value)} />
    </label>
    <p>{t('These lists come from shared reading. Word review history stays private.',
      '詞單來自已分享的閱讀作業。個人溫習記錄只供學生查看。')}</p>
    {!matches.length && <p role="status">{t('No matching words.', '沒有相符的詞語。')}</p>}
    {matches.map(({ item, word }, index) => <div className="family-word" key={index}>
      <div><strong lang="en">{word.term}</strong>
        <HelpAudio lang={lang} speechLang="en" text={word.term} id={word.term} label={t('Listen to ', '聽讀 ') + word.term} /></div>
      <div><strong lang="zh-Hant">{word.meaning.zh}</strong><p lang="en">{word.meaning.en}</p></div>
      <div>{item.title}<small>{t('Shared version', '分享版本')} {item.version} · {item.submitted}</small></div>
    </div>)}
  </div>
}

export function FamilyWork({ lang, items, learner, writingUser, releaseTag, onAsk, view, setView }: Props & { view: FamilyWorkView; setView: (view: FamilyWorkView) => void }) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const [filter, setFilter] = useState<'all' | 'reading' | 'writing'>('all')
  const [selected, setSelected] = useState<Entry>()
  const panel = useRef<HTMLElement>(null)
  const hasWords = items.some(item => item.words.length)
  // Only the guardian catalogue opens the separately authorised writing feed.
  const writing = useFamilyRelease<WritingDesk>(writingUser && view === 'catalogue' ? '/api/pilot/writing' : undefined)
  const desk = writing.data?.userId === writingUser ? writing.data : undefined
  const sharedWriting = desk?.works.filter(work => work.learnerId === learner).flatMap(work => work.versions) ?? []
  const entries: Entry[] = [...items, ...sharedWriting]
  // A changed feed invalidates its old object identities, even on a same-title re-release.
  if (selected && !entries.includes(selected)) setSelected(undefined)
  useLayoutEffect(() => {
    if (view === 'words' && !hasWords) setView('catalogue')
  }, [view, hasWords, setView])
  if (!writingUser && filter === 'writing') setFilter('all')
  const pendingFocus = useRef<number>()
  useLayoutEffect(() => {
    const index = pendingFocus.current
    if (index === undefined) return
    pendingFocus.current = undefined
    const target = panel.current?.querySelector<HTMLElement>('[data-entry="' + index + '"]')
    const focus = target ?? panel.current
    focus?.focus({ preventScroll: true })
    focus?.scrollIntoView({ block: target ? 'nearest' : 'start' })
  }, [view, selected])
  function go(next: FamilyWorkView, entry?: Entry) {
    pendingFocus.current = selected ? entries.indexOf(selected) : -1
    setView(next)
    setSelected(entry)
  }
  return <section ref={panel} className="family-evidence family-card" tabIndex={-1} data-view={view}>
    {view !== 'latest' && <p className="family-owner">{t('Child', '孩子')} · {learner}</p>}
    {view === 'latest' ? <>
      <div className="family-title">
        <h3>{t('Shared work', '分享作品')}</h3>
        <button onClick={() => go('catalogue')}>{t('See all work', '查看全部作品')}</button>
        {hasWords && <button onClick={() => go('words')}>{t('Word list', '詞單')}</button>}
      </div>
      {items.length ? <Reading item={items[0]} lang={lang} preview />
        : writingUser ? <p>{t('Open the catalogue to check for shared writing.', '開啟作品目錄，查看有沒有已分享的寫作。')}</p> : <p>{t('No reading shared this week.', '本週沒有分享閱讀作業。')}</p>}
    </> : selected && entries.includes(selected) ? <>
      <button className="family-back" onClick={() => go('catalogue')}>{t('Back to all work', '返回作品目錄')}</button>
      <p>{'task' in selected ? t('Currently shared writing version', '目前獲分享的寫作版本') : t('Reading shared for this week · Hong Kong time', '本週獲分享的閱讀 · 香港時間')}</p>
      {'task' in selected ? <Writing item={selected} lang={lang} /> : <Reading item={selected} lang={lang} />}
      {onAsk && <a href="#preview-messages" onClick={event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        if ('task' in selected) {
          const work = desk?.works.find(row => row.learnerId === learner && row.versions.includes(selected))
          if (work) onAsk({ kind: 'writing', workId: work.id, learnerId: learner, version: selected.version })
        } else onAsk({ kind: 'reading', learnerId: learner, version: selected.version, releaseTag })
      }}>{t('Ask the school about this work', '向學校查詢這份作品')}</a>}
    </> : <>
      <div className="family-title">
        <h3>{t('Work and words', '作品與詞單')}</h3>
        <button onClick={() => go('latest')}>{t('Back to this week', '返回本週')}</button>
      </div>
      <div className="family-tabs">
        <button aria-pressed={view === 'catalogue'} onClick={() => setView('catalogue')}>{t('Shared versions', '分享版本')}</button>
        {hasWords && <button aria-pressed={view === 'words'} onClick={() => setView('words')}>{t('Word list', '詞單')}</button>}
      </div>
      {view === 'words' ? <Words items={items} lang={lang} /> : <>
        <p>{t('Reading shared for this week (Hong Kong time)', '本週分享的閱讀（香港時間）')}
          {writingUser && t(' and available shared writing', '和仍然有效的寫作分享')}</p>
        <div className="family-buttons">
          <button aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>{t('All', '全部')}</button>
          <button aria-pressed={filter === 'reading'} onClick={() => setFilter('reading')}>{t('Reading', '閱讀')}</button>
          {writingUser && <button aria-pressed={filter === 'writing'} onClick={() => setFilter('writing')}>{t('Writing', '寫作')}</button>}
        </div>
        {entries.map((item, index) => {
          const isWriting = 'task' in item
          if (filter !== 'all' && isWriting !== (filter === 'writing')) return null
          return <div className="family-entry" key={index}>
            <b className={isWriting ? 'writing' : ''}>{isWriting ? t('Writing', '寫作') : t('Reading', '閱讀')}</b>
            <div><strong>{isWriting ? item.task.title : item.title}</strong>
              <small>{t('Shared version', '分享版本')} {item.version} · {isWriting
                ? t('Rubric', '評分準則') + ' v' + item.rubricVersion : item.submitted}</small></div>
            <button data-entry={index} onClick={() => go('catalogue', item)}>{t('Open', '開啟')}</button>
          </div>
        })}
        {filter !== 'writing' && !items.length && <p>{t('No reading shared this week.', '本週沒有分享閱讀作業。')}</p>}
        {writingUser && filter !== 'reading' && (!desk ? writing.error || writing.data
          ? <div role="status">{t('Cannot verify writing access.', '暫時未能核對寫作權限。')}
            <button onClick={writing.retry}>{t('Retry', '重試')}</button></div>
          : <p role="status">{t('Checking writing access…', '正在核對寫作權限…')}</p>
          : !sharedWriting.length && <p>{t('No writing shared yet.', '暫無已分享的寫作。')}</p>)}
      </>}
    </>}
  </section>
}
