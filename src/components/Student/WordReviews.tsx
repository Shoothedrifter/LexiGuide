import { useEffect, useRef, useState } from 'react'
import { apiRequest, ReadingError, type Lang, type Sentence } from '../EvidenceReading/reading-api'
import { activityNames, reviews, PracticeModes, WordRound, type Activity, type Card, type Entry, type Round } from './WordRound'
import { WordGame, WordGameMaker, playable } from './WordGames'
import { WordAudio } from '../Words/WordAudio'

type Props = { lang: Lang; role: 'student' | 'teacher' | 'guardian'; userId: string }
type Edition = { title: string; activity: Activity; packId: string; packVersion: number }
type TeacherPack = Edition & { classId: string; entries: Entry[]; results: { learnerId: string; completed: number; recalled: number }[] }
type PrivateCard = Card & { due: string; starred: boolean; step: number }
type Library = { userId: string; today: string; cards: PrivateCard[]; due: string[]; missed: string[]; assignments: (Edition & { cards: Card[] })[] }
type Roster = { userId: string; classes: string[]; packs: TeacherPack[] }
type Panel = { lang: Lang; refresh: () => void; lost: () => void }
const packs = '/api/pilot/word-packs'
const copyFor = (lang: Lang) => (en: string, zh: string) => lang === 'en' ? en : zh
const unavailable = (error: unknown) => error instanceof ReadingError && [401, 403, 404].includes(error.status)

export function ReadingWord({ lang, source, sentenceId, term, onLookup, disabled, chinese }: {
  lang: Lang; source: string; sentenceId: string; term: string; onLookup: () => Promise<boolean>; disabled: boolean; chinese: boolean
}) {
  const t = copyFor(lang)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [card, setCard] = useState<Card>()
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  async function lookup() {
    if (busy || disabled) return
    setBusy(true)
    setFailed(false)
    try {
      if (!await onLookup() || !dialog.current) return
      const word = await apiRequest<Card>(reviews + '/collect', { source, sentenceId })
      setCard(word)
    } catch { setFailed(true) } finally { setBusy(false) }
  }
  useEffect(() => { if (card && !dialog.current?.open) dialog.current?.showModal() }, [card])
  return <div className="story-gloss">
    <button type="button" ref={trigger} disabled={busy || disabled} aria-haspopup="dialog" onClick={() => void lookup()}>
      {term} · {t('word meaning', '詞義')}</button>
    {failed && <p role="alert">{t('Could not save the word. Try again.', '未能儲存單詞，請重試。')}</p>}
    <dialog ref={dialog} aria-label={t('Meaning of ', '詞義 · ') + term} onClose={() => {
      setCard(undefined)
      // The close event can arrive after the next keyboard action.
      if (document.activeElement === document.body) trigger.current?.focus()
    }}>
      {card && <><h3 lang="en">{card.word}</h3><p lang="en">{card.meaning}</p>
        {chinese && <p lang="zh-Hant">{card.chinese}</p>}<blockquote lang="en">{card.sentence}</blockquote>
        <p>{t('Saved to your private word list.', '已儲存至你的私人詞表。')}</p></>}
      <button type="button" onClick={() => dialog.current?.close()}>{t('Back to sentence', '返回句子')}</button>
    </dialog>
  </div>
}

export function WordReviews({ lang, role, userId }: Props) {
  const t = copyFor(lang)
  const [view, setView] = useState<Library | Roster>()
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const refresh = () => setRevision(i => i + 1)
  function lost() { setView(undefined); setFailed(true) }
  useEffect(() => {
    if (role === 'guardian') return
    const controller = new AbortController()
    async function read() {
      if (document.hidden) return
      try {
        const result = await apiRequest<Library | Roster>(role === 'teacher' ? packs : reviews, undefined, controller.signal)
        if (controller.signal.aborted) return
        if (result.userId !== userId) { lost(); return }
        setView(result)
        setFailed(false)
      } catch (error) {
        if (controller.signal.aborted) return
        if (unavailable(error)) lost()
        else setFailed(true)
      }
    }
    void read()
    const timer = window.setInterval(read, 15000)
    document.addEventListener('visibilitychange', read)
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', read) }
  }, [userId, role, revision])
  if (role === 'guardian') return null
  const panel = { lang, refresh, lost }
  return <div className="word-desk">
    <div className="word-actions"><h1>{role === 'teacher' ? t('Class word packs', '課堂詞包') : t('My word packs', '我的詞包')}</h1>
      <button onClick={refresh}>{t('Refresh word packs', '更新詞包')}</button></div>
    {failed && <p role="alert">{t('Unable to update. Check access and refresh the word packs.', '未能更新。請檢查權限並重新載入詞包。')}</p>}
    {!view && !failed && <p role="status">{t('Opening words…', '正在載入詞包…')}</p>}
    {view && ('classes' in view ? <Teacher {...panel} roster={view} /> : <Learner {...panel} library={view} />)}
  </div>
}

function parseList(raw: string) {
  const entries: Entry[] = []
  const errors: number[] = []
  raw.split(/\r?\n/).forEach((line, i) => {
    if (!line.trim()) return
    const fields = line.split(/[|\t]/).map(v => v.trim())
    const [word, meaning, sentence, parts = ''] = fields
    const syllables = parts.split(/[·\s]+/)
    if (fields.length !== 4 || !/^[a-z]+(?:['-][a-z]+)*$/i.test(word) || word.length > 60 || !meaning || meaning.length > 240
      || !sentence || sentence.length > 400 || !new RegExp('\\b' + word + '\\b', 'i').test(sentence)
      || syllables.length > 12 || syllables.some(s => !s) || syllables.join('').toLowerCase() !== word.toLowerCase()
      || entries.some(e => e.word.toLowerCase() === word.toLowerCase())) errors.push(i + 1)
    else entries.push({ word, meaning, sentence, syllables })
  })
  return { entries, errors }
}

const draftText = (entries: Entry[]) => entries.map(c =>
  [c.word, c.meaning, c.sentence, c.syllables.join('·')].join(' | ')).join('\n')
const sample = 'garden | A place to grow plants. | Our garden has a pond. | gar·den\n'
  + 'basket | A container with a handle. | I carried a basket of pears. | bas·ket\n'
  + 'path | A narrow way to walk. | The path leads to the gate. | path'

function Teacher({ lang, roster, refresh, lost }: Panel & { roster: Roster }) {
  const t = copyFor(lang)
  const names = activityNames(lang)
  const [title, setTitle] = useState('')
  const [classId, setClassId] = useState(roster.classes[0] || '')
  const [activity, setActivity] = useState<Activity>('meaning')
  const [raw, setRaw] = useState(sample)
  const [editing, edit] = useState<TeacherPack>()
  const [checked, check] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, fail] = useState<'changed' | 'connection' | 'invalid'>()
  const [notice, setNotice] = useState('')
  const titleField = useRef<HTMLInputElement>(null)
  const request = useRef<{ id: string; body: string }>()
  const { entries, errors } = parseList(raw)
  const valid = checked && !errors.length && entries.length > 0 && entries.length <= 30
  const currentClass = roster.classes.includes(classId) ? classId : ''
  function prepare(pack?: TeacherPack, revise = false) {
    edit(revise ? pack : undefined)
    setTitle(pack?.title || '')
    setClassId(pack?.classId || roster.classes[0] || '')
    setActivity(pack?.activity || 'meaning')
    setRaw(pack ? draftText(pack.entries) : '')
    check(false)
    fail(undefined)
    setNotice('')
    titleField.current?.focus()
  }
  async function publish() {
    if (!valid || busy || !currentClass || !title.trim()) return
    const payload = { classId: currentClass, title: title.trim(), activity, entries,
      ...(editing && { packId: editing.packId, expectedVersion: editing.packVersion }) }
    const body = JSON.stringify(payload)
    if (request.current?.body !== body) request.current = { id: crypto.randomUUID(), body }
    setBusy(true)
    fail(undefined)
    setNotice('')
    try {
      const saved = await apiRequest<Edition>(packs, { ...payload, requestId: request.current.id })
      request.current = undefined
      prepare()
      setNotice('v' + saved.packVersion)
      refresh()
    } catch (error) {
      if (unavailable(error)) lost()
      else if (error instanceof ReadingError && error.status === 409) { fail('changed'); refresh() }
      else fail(error instanceof ReadingError && error.status === 400 ? 'invalid' : 'connection')
    } finally { setBusy(false) }
  }
  return <WordGameMaker busy={busy} title={title} draft={{ entries, errors }} packs={roster.packs} check={parseList}
    prepare={game => {
      prepare()
      setTitle(game.title)
      setClassId(currentClass)
      setActivity(game.activity)
      setRaw(draftText(game.entries))
    }}>
    <div className="word-publisher">
    <section className="pilot-paper">
      <h2>{editing ? t('Revise edition', '修訂版本') + ' · v' + editing.packVersion : t('Prepare a pack', '準備詞包')}</h2>
      <p>{t('Only eligible class members receive this edition. Earlier editions keep their own answers.',
        '只有已獲授權的班員會收到這個版本。舊版本的作答會獨立保留。')}</p>
      <fieldset className="word-form" disabled={busy}>
        <label>{t('Pack title', '詞包名稱')}<input ref={titleField} value={title} maxLength={80} onChange={e => setTitle(e.target.value)} /></label>
        <div className="word-actions">
          <label>{t('Class', '班別')}<select value={currentClass} disabled={!!editing} onChange={e => setClassId(e.target.value)}>
            {roster.classes.map(c => <option key={c} value={c}>{c}</option>)}</select></label>
          <label>{t('Activity', '活動')}<select value={activity} onChange={e => setActivity(e.target.value as Activity)}>
            {Object.entries(names).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        </div>
        <p id="word-format">{t('One row per word, up to 30. Separate the word, meaning, source sentence and syllables with | or tabs. Use · between syllables.',
          '每行一詞，最多 30 詞。用 | 或定位字元隔開單詞、詞義、原句及音節。音節之間加 ·。')}</p>
        <label>{t('Word list', '詞表')}<textarea lang="en" aria-describedby="word-format" value={raw} rows={7} maxLength={24000}
          placeholder={sample} onChange={e => { setRaw(e.target.value); check(false); fail(undefined) }} /></label>
        <div className="word-actions">
          <button onClick={() => { check(true); setNotice('') }}>{t('Check words', '校對詞表')}</button>
          <button onClick={() => prepare()}>{t('Clear draft', '清除草稿')}</button>
          {!raw && <button onClick={() => setRaw(sample)}>{t('Use example', '使用範例')}</button>}
        </div>
        {checked && !valid && <p role="alert">{errors.length
          ? t('Check duplicate words, source sentences or syllables on lines ', '請檢查重複詞語、原句或音節，行號為 ') + errors.join(', ')
          : t('Enter 1 to 30 words.', '請輸入 1 至 30 個詞語。')}</p>}
        {valid && <>
          <h3>{t('Check the source and syllables before assigning', '派發前請核對原句和音節')}</h3>
          {entries.map((c, index) => <div key={c.word} className="word-line">
            <div lang="en"><strong>{c.syllables.join('·')}</strong> · {c.meaning}<p>{c.sentence}</p></div>
            <button onClick={() => setRaw(draftText(entries.filter((_, i) => i !== index)))}>{t('Delete ', '刪除 ') + c.word}</button>
          </div>)}
          <button className="pilot-primary" disabled={!currentClass || !title.trim()} onClick={() => void publish()}>{t('Assign pack', '派發詞包')}</button>
        </>}
      </fieldset>
      {failure && <p role="alert">{failure === 'changed' ? t('This edition changed. Revise the latest edition.', '版本已更改。請修訂最新版本。')
        : failure === 'invalid' ? t('Check each row and try again.', '請逐行核對後重試。')
        : t('Unable to confirm publication. Retry with the same list.', '未能確認派發，請用同一份詞表重試。')}</p>}
      {notice && <p role="status">{t('Assigned', '已派發')} · {notice}</p>}
    </section>
    <section className="word-results">
    <h2>{t('Class results', '課堂結果')}</h2>
    <p>{t('Counts reflect self-checks and practice attempts. Private reviews stay with the learner.',
      '數字包括自評與練習作答，個人溫習紀錄只供學生查看。')}</p>
    {!roster.packs.length && <p>{t('No packs assigned yet.', '尚未派發詞包。')}</p>}
    {roster.packs.map((pack, i) => <article className="pilot-paper" key={pack.packId + pack.packVersion}>
      <h3>{pack.title} · v{pack.packVersion}</h3>
      <p>{pack.classId} · {names[pack.activity]}</p>
      {pack.results.map(r => <p key={r.learnerId}>{r.learnerId} · {r.completed} / {pack.entries.length} {t('completed', '已完成')}
        {' · '}{r.recalled} {t('recalled', '記得')}</p>)}
      <details><summary>{t('View assigned words', '查看已派發詞語')}</summary>
        {pack.entries.map(e => <p lang="en" key={e.word}>{e.syllables.join('·')} · {e.meaning} · {e.sentence}</p>)}</details>
      <div className="word-actions">
        <button disabled={busy} onClick={() => prepare(pack)}>{t('Copy pack', '複製詞包')}</button>
        {roster.packs.findIndex(p => p.packId === pack.packId) === i &&
          <button disabled={busy} onClick={() => prepare(pack, true)}>{t('Revise pack', '修訂詞包')}</button>}
      </div>
    </article>)}
    </section>
    </div>
  </WordGameMaker>
}

function Learner({ lang, library, refresh, lost }: Panel & { library: Library }) {
  const t = copyFor(lang)
  const [round, start] = useState<Round>()
  const [game, play] = useState<Edition>()
  const [source, read] = useState<Card>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [remove, setRemove] = useState<string>()
  const names = activityNames(lang)
  const { cards, assignments } = library
  // The API caps the next round at five, even when more words are due today.
  const dueCount = cards.filter(card => card.due <= library.today).length
  const select = (ids: string[]) => cards.filter(c => ids.includes(c.cardId)).slice(0, 5)
  function back() { start(undefined); read(undefined); refresh() }
  async function update(card: PrivateCard, action: 'delete' | 'star') {
    if (busy) return
    setBusy(true)
    setError(false)
    try {
      await apiRequest(reviews + '/card', { cardId: card.cardId, action, ...(action === 'star' && { starred: !card.starred }) })
      setRemove(undefined)
      refresh()
    } catch (e) { if (unavailable(e)) lost(); else setError(true) } finally { setBusy(false) }
  }
  const active = game && assignments.find(a => a.packId === game.packId && a.packVersion === game.packVersion)
  if (active) return <WordGame game={{ ...active, entries: active.cards }} back={() => play(undefined)} />
  const visible = new Set([...cards, ...assignments.flatMap(a => a.cards)].map(c => c.cardId))
  if (round?.cards.every(c => visible.has(c.cardId))) return <WordRound lang={lang} round={round} back={back} lost={lost} />
  if (source && visible.has(source.cardId)) return <Source card={source} lang={lang} back={back} />
  return <>
    <section className="pilot-paper word-overview">
      <h2>{t('Private review', '個人溫習')} · {dueCount} {t('due', '個待溫習')}</h2>
      <p>{t('Up to five words per round. Your next review follows the Hong Kong calendar.',
        '每輪最多五個詞語，按香港日期安排下次溫習。')}</p>
      <div className="word-actions">
        <button className="pilot-primary" disabled={!library.due.length} onClick={() => start({
          cards: select(library.due), pool: cards, mode: 'flip', classroom: false })}>{t('Review due words', '溫習到期詞語')}</button>
        <button disabled={!library.missed.length} onClick={() => start({
          cards: select(library.missed), pool: cards, mode: 'match', classroom: false })}>{t('Practise missed words', '錯詞短練')}</button>
      </div>
      {!!library.due.length && <PracticeModes lang={lang} start={mode => start({
        cards: select(library.due), pool: cards, mode, classroom: false })} />}
      {!library.due.length && <p>{t('No words due today.', '今天沒有到期詞語。')}</p>}
    </section>
    <h2>{t('Class packs', '課堂詞包')}</h2>
    {!assignments.length && <p>{t('No class packs yet.', '尚未收到課堂詞包。')}</p>}
    {assignments.map(pack => {
      const remaining = pack.cards.filter(c => !c.result)
      return <article className="pilot-paper word-edition" key={pack.packId + pack.packVersion}>
        <h3>{pack.title} · v{pack.packVersion}</h3>
        <p>{names[pack.activity]} · {pack.cards.length - remaining.length} / {pack.cards.length} {t('completed', '已完成')}</p>
        <progress value={pack.cards.length - remaining.length} max={pack.cards.length} aria-label={t('Class progress', '課堂進度')} />
        <p>{t('Choose any mode. Your teacher receives each result. Spelling is optional.', '可任選模式，每題結果會交給老師。拼寫並非必需。')}</p>
        {!!remaining.length && <PracticeModes lang={lang} classroom start={mode => start({
          classroom: true, mode, cards: remaining.slice(0, 5), pool: pack.cards })} />}
        {remaining.length ? <button className="pilot-primary" onClick={() => start({ classroom: true,
          mode: pack.activity === 'spelling' ? 'spell' : pack.activity === 'meaning' ? 'match' : 'flip',
          cards: remaining.slice(0, 5), pool: pack.cards })}>{t('Start class pack', '開始課堂詞包')}</button>
          : <strong>{t('Class pack complete', '課堂詞包已完成')}</strong>}
        {playable({ ...pack, entries: pack.cards }) && <button onClick={() => play(pack)}>
          {t('Play for practice', '自主試玩')}</button>}
        <details><summary>{t('Study this edition', '學習此版本')}</summary>
          {pack.cards.map(c => <div className="word-line" key={c.cardId}>
            <div lang="en"><strong>{c.word}</strong> · {c.meaning}<p>{c.sentence}</p></div>
            <button onClick={() => start({ classroom: false, preview: true, mode: 'learn', cards: [c], pool: pack.cards })}>
              {t('Study ', '學習 ') + c.word}</button></div>)}
        </details>
      </article>
    })}
    <h2>{t('My words', '我的詞語')} · {cards.length}</h2>
    <p>{t('Look up a word while reading a practice story to save its original sentence here.',
      '在個人閱讀練習中查詞，即可把原句儲存至這裏。')}</p>
    {error && <p role="alert">{t('Could not update your word. Try again.', '未能更新詞語，請重試。')}</p>}
    <div className="study-grid">{cards.map(c => <article className="pilot-paper" key={c.cardId}>
      <h3 lang="en">{c.word}</h3>
      <p lang="en">{c.meaning}</p>
      {c.chinese && lang === 'zh' && <p lang="zh-Hant">{c.chinese}</p>}
      <blockquote lang="en">{c.sentence}</blockquote>
      <p>{c.title} · v{c.packVersion}</p>
      <p>{t('Next review', '下次溫習')} · {c.due}</p>
      <div className="word-actions">
        <WordAudio uiLang={lang} text={c.word} label={t('Hear ', '聆聽 ') + c.word} />
        <button aria-pressed={c.starred} disabled={busy} onClick={() => void update(c, 'star')}>
          {(c.starred ? t('Unstar ', '取消星號 ') : t('Star ', '加上星號 ')) + c.word}</button>
        <button onClick={() => read(c)}>{t('Read source for ', '查看原句 ') + c.word}</button>
        <button onClick={() => start({ mode: 'learn', classroom: false, cards: [c], pool: cards, preview: true })}>
          {t('Practise ', '練習 ') + c.word}</button>
        <button disabled={busy} onClick={() => setRemove(c.cardId)}>{t('Delete ', '刪除 ') + c.word}</button>
      </div>
      {remove === c.cardId && <div className="word-actions">
        <p>{t('Remove from your private list? Class work will stay available.', '從私人詞表刪除？課堂作業會保留。')}</p>
        <button disabled={busy} onClick={() => void update(c, 'delete')}>{t('Confirm removal', '確認刪除')}</button>
        <button onClick={() => setRemove(undefined)}>{t('Cancel', '取消')}</button></div>}
    </article>)}</div>
  </>
}

function Source({ lang, card, back }: { lang: Lang; card: Card; back: () => void }) {
  const t = copyFor(lang)
  const [sentences, setSentences] = useState<Sentence[]>()
  const [failed, setFailed] = useState(false)
  const target = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!card.source) return
    const controller = new AbortController()
    const pack = card.source.replace(/\.v\d+$/, '')
    apiRequest<{ version: string; sentences: Sentence[] }>('/api/packs/' + encodeURIComponent(pack) + '/' +
      encodeURIComponent(card.source), undefined, controller.signal).then(data => {
      if (controller.signal.aborted) return
      if (data.version !== card.source || !data.sentences.some(s => s.id === card.sentenceId && s.text === card.sentence)) {
        setFailed(true); return
      }
      setSentences(data.sentences)
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [card])
  useEffect(() => { target.current?.focus() }, [sentences])
  return <section className="pilot-paper word-source">
    <h2 lang="en">{card.title} · v{card.packVersion}</h2>
    {failed && <p role="alert">{t('The original edition is unavailable.', '原文版本暫未能開啟。')}</p>}
    <div lang="en">{!card.source ? <mark ref={target} tabIndex={-1}>{card.sentence}</mark>
      : sentences?.map(s => s.id === card.sentenceId ? <mark ref={target} key={s.id} tabIndex={-1}>{s.text}</mark>
        : <span key={s.id}> {s.text} </span>)}</div>
    <button onClick={back}>{t('Back to words', '返回詞包')}</button>
  </section>
}
