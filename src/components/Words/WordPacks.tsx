import { useEffect, useState } from 'react'
import { WordAudio } from './WordAudio'
import { PageLink } from '../Student/StudentNav'
import { navigate } from '../../lib/student-navigation'
import { readingLessons } from '../../lib/reading-lessons'
import { loadSettings } from '../../lib/store'
import { changePacks, cityGlosses, dayAfter, libraryKey, loadPacks, reviewCard, type WordPack } from '../../lib/word-packs'

interface Round { cards: string[]; index: number; revealed: boolean; known: number; listen?: boolean }
export function WordPacks({ route }: { route: string }) {
  const [packs, setPacks] = useState(loadPacks)
  const [error, setError] = useState('')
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
    setBusy(true)
    try { await changePacks(change); if (target) navigate(target) }
    catch { setError('Could not save changes on this device. Try again.') }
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
    setBusy(true)
    try {
      const recorded = await reviewCard(pack.id, round.cards[round.index], id, known)
      saveRound({ ...round, known: round.known + Number(recorded), index: round.index + 1, revealed: false })
    } catch { setError('Could not save your review. Try again.') }
    finally { setBusy(false) }
  }
  if (!packId) return <section className="portal-card word-packs"><h2>My word packs</h2>
    <ul>{packs.map(p => <li key={p.id}><PageLink href={'#words/' + p.id}>{p.title}</PageLink> · {p.cards.length} words · {p.cards.filter(c => c.due <= dayAfter()).length} due</li>)}</ul>
    <form onSubmit={e => {
      e.preventDefault()
      if (!title.trim() || busy) return
      const packId = crypto.randomUUID()
      void save(list => list.push({ id: packId, title: title.trim(), cards: [] }), '#words/' + packId)
    }}><label>New pack name <input maxLength={70} value={title} onChange={e => setTitle(e.target.value)} /></label>
      <button disabled={busy || !title.trim()}>Create pack</button></form>{error && <p role="alert">{error}</p>}
  </section>
  if (!pack) return <main className="screen"><h1>Word pack unavailable</h1><PageLink returnTo href="#words">All packs</PageLink></main>
  const story = readingLessons.find(lesson => lesson.wordPack === pack.id)
  const current = round && pack.cards.find(c => c.id === round.cards[round.index])
  const meanings = current ? [...new Set([current.meaning, ...pack.cards.map(c => c.meaning), ...Object.values(cityGlosses).map(c => c.meaning)])].slice(0, 3).sort() : []
  const due = pack.cards.filter(c => c.due <= dayAfter()).length
  return <main className="student-home"><div className="portal-content">
    <PageLink returnTo href="#words">All packs</PageLink>
    <h1>{pack.title}</h1>
    <section className="portal-card word-packs">
      {error && <p role="alert">{error}</p>}
      {!section ? <>
        {story && <PageLink returnTo href={story.reader}>{story.title} · Open reading</PageLink>}
        <p>{due} due for review</p><button onClick={() => beginReview()} disabled={!due}>Review up to five</button>
        {loadSettings().ttsEnabled && <button onClick={() => beginReview(true)} disabled={!due}>Listen and choose</button>}
        <label><input type="checkbox" checked={showZh} onChange={e => setShowZh(e.target.checked)} /> Show Chinese meanings</label>
        <PageLink href={base + '/add'}>Add a word</PageLink>
        <ul>{pack.cards.map(c => <li key={c.id}><strong>{c.term}</strong> · {c.meaning}{showZh && ' · ' + c.chinese}
          {c.source && <p>{c.source.title} · “{c.source.sentence}”</p>}<p>{c.due ? 'Next review · ' + c.due : 'Ready for first review'}</p><WordAudio text={c.term} label={'Hear ' + c.term} />
          <button aria-pressed={!!c.starred} onClick={() => void save(list => {
            const target = list.find(p => p.id === packId)?.cards.find(item => item.id === c.id)
            if (target) target.starred = !target.starred
          })}>{c.starred ? 'Unstar' : 'Star'} {c.term}</button> <PageLink href={base + '/edit/' + c.id}>Edit {c.term}</PageLink>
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
          <label>Word <input value={term} maxLength={60} onChange={e => setTerm(e.target.value)} /></label>
          <label>Meaning <input value={meaning} maxLength={240} onChange={e => setMeaning(e.target.value)} /></label>
          <label>Chinese meaning (optional) <input value={zh} maxLength={120} onChange={e => setZh(e.target.value)} /></label>
          <button disabled={busy || !term.trim() || !meaning.trim()}>Save word</button> <PageLink returnTo href={base}>Cancel</PageLink>
        </form> : section === 'cards' && round ? <>
          {round.index >= round.cards.length ? <><h2>Set finished</h2><p>{round.known} of {round.cards.length} recalled.</p></> :
            current ? <><p>Card {round.index + 1} of {round.cards.length}</p>{round.listen ? <>
              <h2>Listen and choose the meaning</h2><WordAudio text={current.term} label="Play word" />
              {meanings.map(m => <button key={m} disabled={busy} onClick={() => void rate(m === current.meaning)}>{m}</button>)}
              <button onClick={() => saveRound({ ...round, listen: false })}>Use written cards</button></> :
              <><h2>{current.term}</h2><WordAudio text={current.term} label="Hear this word" />
              {round.revealed ? <><p>{current.meaning}</p><button disabled={busy} onClick={() => void rate(false)}>Not yet</button>
                <button disabled={busy} onClick={() => void rate(true)}>I knew it</button></> :
                <button onClick={() => saveRound({ ...round, revealed: true })}>Show meaning</button>}</>}</> : <p>This word is no longer in the pack.</p>}
          <PageLink returnTo href={base}>Back to this pack</PageLink>
        </> : <PageLink returnTo href={base}>Back to this pack</PageLink>}
    </section>
  </div></main>
}
