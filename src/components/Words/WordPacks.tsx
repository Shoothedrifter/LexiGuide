import { useEffect, useState } from 'react'
import { useLocale } from '../../lib/locale'
import { uiText } from '../../lib/ui-copy'
import { WordAudio } from './WordAudio'
import { PageLink } from '../Student/StudentNav'
import { navigate } from '../../lib/student-navigation'
import { readingLessons } from '../../lib/reading-lessons'
import { loadSettings } from '../../lib/store'
import { changePacks, cityGlosses, dayAfter, libraryKey, loadPacks, reviewCard, type WordPack } from '../../lib/word-packs'

interface Round { cards: string[]; index: number; revealed: boolean; known: number; listen?: boolean }
export function WordPacks({ route }: { route: string }) {
  const { t, lang } = useLocale()
  const copy = uiText(lang)
  const titleFor = (p: WordPack) => t(p.title, p.id === 'reading' ? '我的閱讀詞彙' : p.id === 'seed-shelf' ? 'The Seed Shelf 詞彙' : p.title)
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
  const [showZh, setShowZh] = useState(false)
  const [busy, setBusy] = useState(false)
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
    try { await changePacks(change); if (target) navigate(target) }
    catch { setError('saveError') }
    finally { setBusy(false) }
  }
  function beginReview(listen = false) {
    if (!pack) return
    const cards = pack.cards.filter(c => c.due <= dayAfter()).slice(0, 5).map(c => c.id)
    if (!cards.length) return
    const run = crypto.randomUUID()
    sessionStorage.setItem(libraryKey() + '.round.' + pack.id + '.' + run, JSON.stringify({ cards, index: 0, revealed: false, known: 0, listen }))
    navigate(base + '/cards/' + run)
  }
  async function rate(known: boolean) {
    if (!pack || !round || busy) return
    setError(undefined)
    setBusy(true)
    try {
      const recorded = await reviewCard(pack.id, round.cards[round.index], id, known)
      saveRound({ ...round, known: round.known + Number(recorded), index: round.index + 1, revealed: false })
    } catch { setError('reviewError') }
    finally { setBusy(false) }
  }
  if (!packId) return <section className="portal-card word-packs"><h2>{copy('myPacks')}</h2>
    <ul>{packs.map(p => <li key={p.id}><PageLink href={'#words/' + p.id}>{titleFor(p)}</PageLink> · {p.cards.length} {t('words', '個詞語')} · {p.cards.filter(c => c.due <= dayAfter()).length} {t('due', '個待溫習')}</li>)}</ul>
    <form onSubmit={e => {
      e.preventDefault()
      if (!title.trim() || busy) return
      const packId = crypto.randomUUID()
      void save(list => list.push({ id: packId, title: title.trim(), cards: [] }), '#words/' + packId)
    }}><label>{copy('packName')} <input maxLength={70} value={title} onChange={e => setTitle(e.target.value)} /></label>
      <button disabled={busy || !title.trim()}>{copy('createPack')}</button></form>{error && <p role="alert">{copy(error)}</p>}
  </section>
  if (!pack) return <main className="screen"><h1>{copy('noPack')}</h1><PageLink returnTo href="#words">{copy('allPacks')}</PageLink></main>
  const story = readingLessons.find(lesson => lesson.wordPack === pack.id)
  const current = round && pack.cards.find(c => c.id === round.cards[round.index])
  const meanings = current ? [...new Set([current.meaning, ...pack.cards.map(c => c.meaning), ...Object.values(cityGlosses).map(c => c.meaning)])].slice(0, 3).sort() : []
  const due = pack.cards.filter(c => c.due <= dayAfter()).length
  return <main className="student-home"><div className="portal-content">
    <PageLink returnTo href="#words">{copy('allPacks')}</PageLink>
    <h1>{titleFor(pack)}</h1>
    <section className="portal-card word-packs">
      {error && <p role="alert">{copy(error)}</p>}
      {!section ? <>
        {story && <PageLink returnTo href={story.reader}>{story.title} · {t('Open reading', '開啟閱讀')}</PageLink>}
        <p>{due} {t('due for review', '個詞語待溫習')}</p>
        {!pack.cards.length && <p>{copy('emptyPack')}</p>}<button onClick={() => beginReview()} disabled={!due}>{copy('review')}</button>
        {loadSettings().ttsEnabled && <button onClick={() => beginReview(true)} disabled={!due}>{copy('listenChoose')}</button>}
        <label><input type="checkbox" checked={showZh} onChange={e => setShowZh(e.target.checked)} /> {t('Show Chinese meanings', '顯示中文詞義')}</label>
        <PageLink href={base + '/add'}>{copy('addWord')}</PageLink>
        <ul>{pack.cards.map(c => <li key={c.id}><strong lang="en">{c.term}</strong> · <span lang="en">{c.meaning}</span>{showZh && ' · ' + c.chinese}
          {c.source && <p>{c.source.title} · “{c.source.sentence}”</p>}<p>{c.due ? t('Next review · ', '下次溫習 · ') + c.due : copy('firstReview')}</p><WordAudio uiLang={lang} sentenceId={c.source?.sentenceId} text={c.term} label={t('Hear ', '聆聽') + c.term} />
          <button aria-pressed={!!c.starred} onClick={() => void save(list => {
            const target = list.find(p => p.id === packId)?.cards.find(item => item.id === c.id)
            if (target) target.starred = !target.starred
          })}>{c.starred ? copy('unstar') : copy('star')} {c.term}</button> <PageLink href={base + '/edit/' + c.id}>{t('Edit', '編輯')} {c.term}</PageLink>
        </li>)}</ul></> : section === 'add' || (section === 'edit' && card) ? <form onSubmit={e => {
          e.preventDefault()
          if (!term.trim() || !meaning.trim() || busy) return
          void save(list => {
            const target = list.find(p => p.id === packId)!
            const values = { term: term.trim(), meaning: meaning.trim(), chinese: zh.trim() }
            if (card) Object.assign(target.cards.find(c => c.id === id)!, values)
            else target.cards.push({ id: crypto.randomUUID(), ...values, due: dayAfter(), step: 0 })
          }, base)
        }}>
          <label>{copy('word')} <input value={term} maxLength={60} onChange={e => setTerm(e.target.value)} /></label>
          <label>{copy('meaning')} <input value={meaning} maxLength={240} onChange={e => setMeaning(e.target.value)} /></label>
          <label>{copy('chineseMeaning')} <input value={zh} maxLength={120} onChange={e => setZh(e.target.value)} /></label>
          <button disabled={busy || !term.trim() || !meaning.trim()}>{copy('saveWord')}</button> <PageLink returnTo href={base}>{copy('cancel')}</PageLink>
        </form> : section === 'cards' && round ? <>
          {round.index >= round.cards.length ? <><h2>{copy('finishSet')}</h2><p>{t(round.known + ' of ' + round.cards.length + ' recalled.', '記得 ' + round.known + ' / ' + round.cards.length + ' 個詞語。')}</p></> :
            current ? <><p>{t('Card', '詞卡')} {round.index + 1} {t('of', '/')} {round.cards.length}</p>{round.listen ? <>
              <h2>{copy('hearChoose')}</h2><WordAudio uiLang={lang} sentenceId={current.source?.sentenceId} text={current.term} label={copy('playWord')} />
              {meanings.map(m => <button key={m} disabled={busy} onClick={() => void rate(m === current.meaning)}>{m}</button>)}
              <button onClick={() => saveRound({ ...round, listen: false })}>{copy('written')}</button></> :
              <><h2>{current.term}</h2><WordAudio uiLang={lang} sentenceId={current.source?.sentenceId} text={current.term} label={copy('hearWord')} />
              {round.revealed ? <><p>{current.meaning}</p><button disabled={busy} onClick={() => void rate(false)}>{copy('notYet')}</button>
                <button disabled={busy} onClick={() => void rate(true)}>{copy('knewIt')}</button></> :
                <button onClick={() => saveRound({ ...round, revealed: true })}>{copy('showMeaning')}</button>}</>}</> : <p>{copy('removedWord')}</p>}
          <PageLink returnTo href={base}>{copy('backPack')}</PageLink>
        </> : <PageLink returnTo href={base}>{copy('backPack')}</PageLink>}
    </section>
  </div></main>
}
