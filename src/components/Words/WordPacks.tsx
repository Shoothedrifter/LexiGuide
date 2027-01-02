import { useEffect, useRef, useState } from 'react'
import { useLocale } from '../../lib/locale'
import { uiText } from '../../lib/ui-copy'
import { PageLink } from '../Student/StudentNav'
import { PracticeModes, modeNames, WordQuestion, type Mode } from '../Student/WordRound'
import { navigate } from '../../lib/student-navigation'
import { readingLessons } from '../../lib/reading-lessons'
import { loadSettings } from '../../lib/store'
import { changePacks, dayAfter, libraryKey, loadPacks, reviewCard, type WordPack } from '../../lib/word-packs'
import { PackWords } from './PackWords'
import './word-packs.css'

interface Round {
  cards: string[]; index: number; revealed: boolean; known: number
  listen?: boolean; mode?: Mode; preview?: boolean; last?: boolean
}
const parts: Record<string, string> = {
  city: 'cit·y', envelopes: 'en·ve·lopes', alike: 'a·like', label: 'la·bel', lunchtime: 'lunch·time', notebook: 'note·book',
}
function entry(c: WordPack['cards'][number], build = false) {
  const split = Object.hasOwn(parts, c.term.toLowerCase()) && parts[c.term.toLowerCase()]
  // Use letters for new words without a verified syllable breakdown.
  const syllables = split ? split.split('·') : build && c.term.length > 1 && !c.source ? Array.from(c.term) : [c.term]
  return { word: c.term, meaning: c.meaning, sentence: c.source?.sentence ?? '', sentenceId: c.source?.sentenceId,
    chinese: c.chinese, syllables }
}
const dueCards = (p: WordPack) => p.cards.filter(c => c.due <= dayAfter())
const scheduledRound = (p: WordPack) => dueCards(p).slice(0, 5)

export function WordPacks({ route }: { route: string }) {
  const { t, lang } = useLocale()
  const copy = uiText(lang)
  const titleFor = (p: WordPack) => t(p.title, p.id === 'reading' ? '我的閱讀詞彙' : p.id === 'seed-shelf' ? 'The Seed Shelf 詞彙' : p.title)
  const wordCount = (n: number) => t(n + (n === 1 ? ' word' : ' words'), n + ' 個詞語')
  const roundLabel = (n: number) => t(wordCount(n) + ' this round', '本輪 ' + wordCount(n))
  const [packs, setPacks] = useState(loadPacks)
  const [error, setError] = useState<'saveError' | 'reviewError'>()
  const [, packId, section, id] = route.split('/')
  const pack = packs.find(p => p.id === packId)
  const base = '#words/' + packId
  const card = pack?.cards.find(c => c.id === id)
  const [term, setTerm] = useState(card?.term ?? '')
  const [meaning, setMeaning] = useState(card?.meaning ?? '')
  const [zh, setZh] = useState(card?.chinese ?? '')
  const [title, setTitle] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const [remove, confirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const audio = loadSettings().ttsEnabled
  const roundKey = libraryKey() + '.round.' + packId + '.' + id
  const [round, setRound] = useState<Round | null>(() => section === 'cards' ? JSON.parse(sessionStorage.getItem(roundKey) ?? 'null') : null)
  useEffect(() => {
    const refresh = () => setPacks(loadPacks())
    window.addEventListener('storage', refresh)
    window.addEventListener('wordpackschange', refresh)
    return () => { window.removeEventListener('storage', refresh); window.removeEventListener('wordpackschange', refresh) }
  }, [])
  function saveRound(value: Round) {
    sessionStorage.setItem(roundKey, JSON.stringify(value))
    setRound(value)
  }
  async function save(change: (list: WordPack[]) => void, target?: string) {
    setError(undefined)
    setBusy(true)
    try { await changePacks(change); if (target) navigate(target); return true }
    catch { setError('saveError'); return false }
    finally { setBusy(false) }
  }
  function beginReview(source: WordPack, mode: Mode = 'flip', missed = false) {
    const due = scheduledRound(source)
    const pool = missed ? source.cards.filter(c => c.lastKnown === false) : due.length ? due : source.cards
    const preview = missed || !due.length
    const cards = pool.map(c => c.id)
    if (!cards.length) return
    const run = crypto.randomUUID()
    const value: Round = { cards, index: 0, revealed: false, known: 0, mode, preview }
    sessionStorage.setItem(libraryKey() + '.round.' + source.id + '.' + run, JSON.stringify(value))
    navigate('#words/' + source.id + '/cards/' + run)
  }
  async function rate(known: boolean) {
    if (!pack || !round || busy) return
    setError(undefined)
    setBusy(true)
    try {
      const recorded = round.preview ? known : await reviewCard(pack.id, round.cards[round.index], id, known)
      saveRound({ ...round, last: recorded, known: round.known + Number(recorded), index: round.index + 1, revealed: false })
    } catch { setError('reviewError') }
    finally { setBusy(false) }
  }
  if (!packId) {
    const first = packs.find(p => dueCards(p).length)
    const size = first ? scheduledRound(first).length : 0
    const due = packs.reduce((count, p) => count + dueCards(p).length, 0)
    const total = packs.reduce((count, p) => count + p.cards.length, 0)
    return <>
      <header className="study-heading">
        <div><h1>{copy('myPacks')}</h1>
          <p>{t(wordCount(total) + ' in ' + packs.length + (packs.length === 1 ? ' pack' : ' packs'), '共 ' + packs.length + ' 個詞包、' + wordCount(total))}
            {' · '}<strong>{t(due + ' ready to review', due + ' 個待溫習')}</strong></p>
        </div>
        <div className="study-actions">
          <button onClick={() => dialog.current?.showModal()}><span aria-hidden="true">＋</span>{t('New pack', '新建詞包')}</button>
        </div>
      </header>
      {first && <section className="next-review" aria-label={t('Next review round', '下一輪溫習')}>
        <div id="round-details"><strong>{titleFor(first)}</strong><span>{roundLabel(size)}</span></div>
        <button className="study-primary" aria-describedby="round-details" onClick={() => beginReview(first)}>
          {t('Review ' + size + ' now', '立即溫習 ' + size + ' 詞')}</button>
      </section>}
      <dialog className="study-dialog" ref={dialog} aria-labelledby="pack-title">
        <form onSubmit={e => {
          e.preventDefault()
          if (!title.trim() || busy) return
          const id = crypto.randomUUID()
          void save(list => list.push({ id, title: title.trim(), cards: [] }), '#words/' + id)
        }}>
          <h2 id="pack-title">{copy('createPack')}</h2>
          <label>{copy('packName')} <input maxLength={70} value={title} onChange={e => setTitle(e.target.value)} /></label>
          <div className="study-actions"><button className="study-primary" disabled={busy || !title.trim()}>{copy('createPack')}</button>
            <button type="button" onClick={() => dialog.current?.close()}>{copy('cancel')}</button></div>
          {error && <p role="alert">{copy(error)}</p>}
        </form>
      </dialog>
      <div className="study-grid">{packs.map(p => {
        const story = readingLessons.find(item => item.wordPack === p.id)
        const known = p.cards.filter(c => c.lastKnown).length
        return <article className="study-tile pack-tile" key={p.id} data-course={p.id === 'seed-shelf'}>
          <h2>{titleFor(p)}</h2>
          <small>{story ? (p.id === 'seed-shelf' ? t('Course pack', '課程詞包') : t('Saved while reading', '閱讀查詞')) : t('Made by you', '個人詞包')}
            {' · '}{wordCount(p.cards.length)}</small>
          <progress aria-label={t('Recalled', '記得')} value={known} max={p.cards.length || 1} />
          <small>{known} {t('recalled', '個記得')} · {dueCards(p).length} {t('due', '個待溫習')}</small>
          <div className="study-actions">
            {p.cards.length > 0 && <button className="study-primary" onClick={() => beginReview(p, 'learn')}>{t('Study', '學習')}</button>}
            <PageLink className="study-button" href={'#words/' + p.id} aria-label={titleFor(p)}>{t('Open', '開啟')}</PageLink>
          </div>
        </article>
      })}</div>
    </>
  }
  if (!pack) return <main className="screen"><h1>{copy('noPack')}</h1><PageLink returnTo href="#words">{copy('allPacks')}</PageLink></main>
  const story = readingLessons.find(lesson => lesson.wordPack === pack.id)
  const current = round && pack.cards.find(c => c.id === round.cards[round.index])
  const previous = round && pack.cards.find(c => c.id === round.cards[round.index - 1])
  const mode = round?.mode ?? (round?.listen ? 'listen' : 'flip')
  const due = dueCards(pack).length
  const duplicate = pack.cards.some(c => c.id !== card?.id && c.term.toLowerCase() === term.trim().toLowerCase())
  return <main className="student-home"><div className="portal-content study-page pack-page">
    {error && <p role="alert">{copy(error)}</p>}
    {section === 'cards' && round ? <section className="word-round personal-round" data-mode={mode}>
      <div className="word-actions">
        <PageLink className="study-button" returnTo href={base}>{copy('backPack')}</PageLink>
        <PageLink href="#words">{copy('allPacks')}</PageLink>
        <strong>{round.index} / {round.cards.length}</strong>
      </div>
      <progress aria-label={t('Round progress', '本輪進度')} value={round.index} max={round.cards.length} />
      <h1>{titleFor(pack)}</h1>
      {round.preview && <p>{t('Extra practice · no changes to your schedule', '自由練習 · 不更改溫習日程')}</p>}
      {previous && round.last !== undefined && <div role="status" className="word-feedback">
        <small>{t('Last word', '上一個詞語')} · </small>
        <strong>{round.last ? t('Recalled', '記得') : t('Keep practising', '再試一次')}</strong>
        <p>{previous.term} · {previous.meaning}</p>
        {!round.preview && previous.due && <p>{t('Next review · ', '下次溫習 · ')}{previous.due}</p>}
      </div>}
      {round.index >= round.cards.length ? <><h2>{copy('finishSet')}</h2>
        <p>{t(round.known + ' of ' + round.cards.length + ' recalled.', '記得 ' + round.known + ' / ' + round.cards.length + ' 個詞語。')}</p></>
        : current ? <>
          <label>{t('Practice mode', '練習模式')}
            <select disabled={busy} value={mode} onChange={e => saveRound({ ...round, revealed: false, mode: e.target.value as Mode })}>
              {Object.entries(modeNames(lang)).map(([key, name]) => <option key={key} disabled={key === 'listen' && !audio} value={key}>{name}</option>)}
            </select>
          </label>
          <WordQuestion key={current.id + mode} card={entry(current, mode === 'syllables')} pool={pack.cards.map(item => entry(item))} lang={lang} mode={mode}
            personal disabled={busy} revealed={round.revealed} reveal={() => saveRound({ ...round, revealed: true })} submit={known => void rate(known)} />
          {mode === 'listen' && <button onClick={() => saveRound({ ...round, mode: 'flip', revealed: false })}>{copy('written')}</button>}
        </> : <p>{copy('removedWord')}</p>}
    </section> : <>
      <PageLink returnTo href="#words">{copy('allPacks')}</PageLink>
      <header className="study-heading"><div><h1>{titleFor(pack)}</h1>
        {story && <PageLink returnTo href={story.reader}>{story.title} · {t('Open reading', '開啟閱讀')}</PageLink>}</div>
        {!section && <div className="study-actions">
          <button disabled={busy} onClick={() => {
            const id = crypto.randomUUID()
            void save(list => list.push({ id, title: t('Copy of ', '副本 · ') + titleFor(pack),
              cards: pack.cards.map(({ term, meaning, chinese, source }) =>
                ({ id: crypto.randomUUID(), term, meaning, chinese, source, step: 0, due: dayAfter() })) }), '#words/' + id)
          }}>{t('Make a copy', '製作副本')}</button>
          {/^[0-9a-f-]{36}$/.test(pack.id) &&
            <button disabled={busy} onClick={() => confirm(true)}>{t('Delete pack', '刪除詞包')}</button>}
        </div>}
      </header>
      {!section ? <>
        {remove && <div className="study-actions"><p>{t('Delete this pack and its review history?', '刪除此詞包及其溫習紀錄？')}</p>
          <button disabled={busy} onClick={() => void save(list => {
            const index = list.findIndex(p => p.id === packId)
            if (index >= 0) list.splice(index, 1)
          }, '#words')}>{t('Confirm removal', '確認刪除')}</button>
          <button onClick={() => confirm(false)}>{copy('cancel')}</button></div>}
        {!!pack.cards.length && <><PracticeModes lang={lang} audio={audio} start={mode => beginReview(pack, mode)} />
        <div className="study-actions pack-review">
          <p>{due} {t('due for review', '個詞語待溫習')}</p>
          {due > 0 && <strong>{roundLabel(scheduledRound(pack).length)}</strong>}
          <button className="study-primary" onClick={() => beginReview(pack)} disabled={!due}>{copy('review')}</button>
          {pack.cards.some(c => c.lastKnown === false) && <button onClick={() => beginReview(pack, 'match', true)}>{t('Practise missed words', '錯詞短練')}</button>}
        </div></>}
        <PackWords pack={pack} busy={busy} save={save} />
      </> : section === 'add' || (section === 'edit' && card) ? <form className="study-form" onSubmit={e => {
        e.preventDefault()
        if (!term.trim() || !meaning.trim() || busy || duplicate) return
        void save(list => {
          const target = list.find(p => p.id === packId)!
          const values = { term: term.trim(), meaning: meaning.trim(), chinese: zh.trim() }
          if (target.cards.some(c => c.id !== card?.id && c.term.toLowerCase() === values.term.toLowerCase())) throw Error('Duplicate')
          if (card) Object.assign(target.cards.find(c => c.id === id)!, values)
          else target.cards.push({ id: crypto.randomUUID(), ...values, due: dayAfter(), step: 0 })
        }, base)
      }}>
        <label>{copy('word')} <input value={term} maxLength={60} onChange={e => setTerm(e.target.value)} /></label>
        {duplicate && <p role="alert">{t('This word is already in the pack.', '此詞語已在詞包內。')}</p>}
        <label>{copy('meaning')} <input value={meaning} maxLength={240} onChange={e => setMeaning(e.target.value)} /></label>
        <label>{copy('chineseMeaning')} <input value={zh} maxLength={120} onChange={e => setZh(e.target.value)} /></label>
        <div className="study-actions"><button className="study-primary" disabled={busy || duplicate || !term.trim() || !meaning.trim()}>{copy('saveWord')}</button>
          <PageLink returnTo href={base}>{copy('cancel')}</PageLink></div>
      </form> : <PageLink returnTo href={base}>{copy('backPack')}</PageLink>}
    </>}
  </div></main>
}
