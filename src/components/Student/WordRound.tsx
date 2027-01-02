import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { WordAudio } from '../Words/WordAudio'
import './word-reviews.css'
import { apiRequest, ReadingError, type Lang } from '../EvidenceReading/reading-api'

export type Entry = { word: string; meaning: string; sentence: string; syllables: string[] }
export type Card = Entry & { cardId: string; title: string; packVersion: number; source?: string; sentenceId?: string;
  chinese?: string; result?: 'known' | 'again' | null }
export type Activity = 'meaning' | 'spelling' | 'exam'
export type Mode = 'learn' | 'flip' | 'match' | 'syllables' | 'listen' | 'spell'
export type Round = { cards: Card[]; pool: Card[]; mode: Mode; classroom: boolean; preview?: boolean }
export const reviews = '/api/me/word-reviews'

export const activityNames = (lang: Lang) => lang === 'en'
  ? { meaning: 'Meanings', spelling: 'Optional spelling', exam: 'Pre-exam review' }
  : { meaning: '配對詞義', spelling: '自選拼寫', exam: '考前溫習' }

export function modeNames(lang: Lang) {
  return lang === 'en'
    ? { learn: 'Learn', flip: 'Flashcards', match: 'Match a meaning', syllables: 'Build syllables', listen: 'Listen and choose', spell: 'Spelling' }
    : { learn: '學習', flip: '翻卡', match: '配對詞義', syllables: '拼音節', listen: '聆聽並選擇', spell: '拼寫' }
}
export function PracticeModes({ lang, start, classroom, disabled, audio = true }: {
  lang: Lang; start: (mode: Mode) => void; classroom?: boolean; disabled?: boolean; audio?: boolean
}) {
  const label = classroom ? (lang === 'en' ? 'Class practice activities' : '課堂練習項目') : (lang === 'en' ? 'Practice activities' : '練習項目')
  const hints = lang === 'en'
    ? ['Choose a meaning', 'Turn and check', 'Pair word and meaning', 'Put the parts in order', 'Hear it, choose it', 'Write from memory']
    : ['選出意思', '翻卡自評', '詞語和意思配對', '依次組合詞語', '聽詞選義', '憑記憶寫出單詞']
  return <div role="group" aria-label={label} className="mode-grid">
    {Object.entries(modeNames(lang)).map(([mode, name], i) => <button key={mode} aria-label={name}
      disabled={disabled || (mode === 'listen' && !audio)} onClick={() => start(mode as Mode)}>
      <strong>{name}</strong><span>{hints[i]}</span>
    </button>)}
  </div>
}

function shuffle<T>(items: T[]) {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const other = copy[j]
    copy[j] = copy[i]
    copy[i] = other
  }
  return copy
}

type Answer = { cardId: string; packVersion: number; reviewId: string; mode: Mode; result: 'known' | 'again' }
type Feedback = { card: Card; known: boolean; due?: string }

export function WordRound({ round, lang, back, lost }: {
  round: Round; lang: Lang; back: () => void; lost: () => void
}) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const [mode, setMode] = useState(round.mode)
  const [index, setIndex] = useState(0)
  const [last, setLast] = useState<Feedback>()
  const [busy, setBusy] = useState(false)
  const [retry, setRetry] = useState<Answer>()
  const [changed, setChanged] = useState(false)
  const current = round.cards[index]
  const heading = useRef<HTMLHeadingElement>(null)
  const guard = useRef(false)
  useEffect(() => { heading.current?.focus() }, [index, changed])
  async function save(answer: Answer) {
    if (guard.current) return
    guard.current = true
    setBusy(true)
    window.speechSynthesis?.cancel()
    try {
      const receipt = round.preview ? undefined : await apiRequest<{ due: string }>(reviews, answer)
      setRetry(undefined)
      setLast({ card: current, known: answer.result === 'known', due: receipt?.due })
      setIndex(i => i + 1)
    } catch (error) {
      if (error instanceof ReadingError && [401, 403, 404].includes(error.status)) lost()
      else if (error instanceof ReadingError && [400, 409].includes(error.status)) setChanged(true)
      else setRetry(answer)
    } finally { guard.current = false; setBusy(false) }
  }
  return <section className="word-round" data-mode={mode}>
    <div className="word-actions">
      <button disabled={busy} onClick={back}>{t('Back to words', '返回詞包')}</button>
      <h2 ref={heading} tabIndex={-1}>{changed ? t('Progress changed on another device', '其他裝置已更新進度')
        : current ? t('Word ', '詞語 ') + (index + 1) + ' / ' + round.cards.length : t('Round complete', '本輪完成')}</h2>
    </div>
    <progress value={index} max={round.cards.length} aria-label={t('Round progress', '本輪進度')} />
    <p className="lesson-kicker">{round.preview ? t('Extra practice · no changes to your schedule', '自由練習 · 不更改溫習日程')
      : round.classroom ? t('Class pack · each result goes to your teacher', '課堂詞包 · 每題結果會交給老師')
      : t('Private practice · only you see your answers', '私人溫習 · 只有你可查看答案')}</p>
    {last && <div role="status" className="word-feedback">
      <small>{t('Last word', '上一個詞語')} · </small>
      <strong>{last.known ? t('Recalled', '記得') : t('Keep practising', '再試一次')}</strong>
      <p lang="en">{last.card.word} · {last.card.meaning}</p>
      <p lang="en">{last.card.syllables.join(' · ')} · {last.card.sentence}</p>
      {last.due && <p>{t('Next review', '下次溫習')} · {last.due}</p>}
    </div>}
    {current && !changed && <>
      <label>{t('Practice mode', '練習模式')}
        <select disabled={busy || !!retry} value={mode} onChange={event => setMode(event.target.value as Mode)}>
          {Object.entries(modeNames(lang)).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      <WordQuestion key={current.cardId + mode} card={current} mode={mode} pool={round.pool} lang={lang}
        disabled={busy || !!retry} submit={known => void save({ cardId: current.cardId, packVersion: current.packVersion,
          reviewId: crypto.randomUUID(), mode, result: known ? 'known' : 'again' })} />
    </>}
    {retry && <div role="alert">{t('Connection lost. Retry this answer to check that it was saved.',
      '連線中斷。請重試以確認答案已儲存。')} <button disabled={busy} onClick={() => void save(retry)}>{t('Retry answer', '重試儲存')}</button></div>}
  </section>
}

export function WordQuestion({ card, mode, pool, lang, disabled, submit, personal, revealed, reveal }: {
  card: Entry & { chinese?: string; sentenceId?: string }; mode: Mode; pool: Entry[]; lang: Lang; disabled: boolean
  submit: (known: boolean) => void; personal?: boolean; revealed?: boolean; reveal?: () => void
}) {
  const t = (en: string, zh: string) => lang === 'en' ? en : zh
  const [flipped, flip] = useState(false)
  const [noVoice, setNoVoice] = useState(false)
  const [guess, setGuess] = useState('')
  const [studying, study] = useState(false)
  const spelling = useRef<HTMLInputElement>(null)
  const wasStudying = useRef(false)
  useLayoutEffect(() => {
    if (wasStudying.current && !studying) spelling.current?.focus()
    wasStudying.current = studying
  }, [studying])
  const [chosen, choose] = useState<number[]>([])
  const [options] = useState(() => shuffle([...new Set([card.meaning, ...pool.map(c => c.meaning),
    'A small light carried in one hand.', 'A break between two lessons.', 'A place to leave a bicycle.'])].slice(0, 3)))
  const [tiles] = useState(() => shuffle(card.syllables.length > 1 ? card.syllables :
    [...new Set([card.word, ...pool.filter(c => c.syllables.length === 1).map(c => c.word), 'leaf', 'blue', 'star'])].slice(0, 3)))
  useEffect(() => () => { window.speechSynthesis?.cancel() }, [])
  function listen() {
    const voice = window.speechSynthesis?.getVoices().find(v => v.localService && /^en(-|$)/i.test(v.lang))
    if (!voice) { setNoVoice(true); return }
    const speech = new SpeechSynthesisUtterance(card.word)
    speech.voice = voice
    speech.lang = voice.lang
    speech.onerror = e => { if (!['interrupted', 'canceled'].includes(e.error)) setNoVoice(true) }
    setNoVoice(false)
    window.speechSynthesis.cancel()
    window.speechSynthesis.speak(speech)
  }
  const shown = revealed ?? flipped
  const listenLabel = mode === 'listen' ? t('Play word', '播放單詞') : t('Hear this word', '聆聽這個詞語')
  const audio = personal ? <WordAudio uiLang={lang} text={card.word} sentenceId={card.sentenceId} label={listenLabel} /> :
    <><button onClick={listen}>{listenLabel}</button>
      {noVoice && <p role="status">{t('Local English audio is unavailable. Use the written word instead.',
        '本機沒有可用的英語語音，請看以下單詞。')} <strong lang="en">{card.word}</strong></p>}</>
  return <fieldset className="word-question" disabled={disabled}>
    <legend>{mode === 'listen' ? t('Which meaning did you hear?', '你聽到的單詞是甚麼意思？')
      : mode === 'spell' ? t('Write the word from memory.', '憑記憶寫出單詞。')
      : mode === 'syllables' ? t('Choose the parts in order.', '依次選擇詞語的各部分。')
      : mode === 'match' ? t('Pair the word with its meaning.', '把單詞和詞義配對。') : t('Think of the meaning.', '想想這個詞的意思。')}</legend>
    {mode === 'flip' && (shown ? <>
      <div className="word-face"><h3 lang="en">{card.word}</h3><p lang="en">{card.meaning}</p>
        {lang === 'zh' && card.chinese && <p>{card.chinese}</p>}
        {card.sentence && <blockquote lang="en">{card.sentence}</blockquote>}</div>
      <div className="word-actions"><button onClick={() => submit(false)}>
        {personal ? t('Not yet', '還未記得') : t('Try again tomorrow', '明天再練')}</button>
        <button className="pilot-primary" onClick={() => submit(true)}>
          {personal ? t('I knew it', '我記得') : t('I remembered', '我記得')}</button></div>
    </> : <div className="word-face word-front">
      <h3 lang="en" aria-label={card.word}>{card.syllables.join('·')}</h3>
      <button onClick={() => reveal ? reveal() : flip(true)}>{t('Show meaning', '顯示詞義')}</button>
    </div>)}
    {mode === 'learn' && <h3 lang="en">{card.syllables.join('·')}</h3>}
    {(mode === 'spell' || mode === 'syllables') && <p lang="en">{card.meaning}</p>}
    <div className="word-actions">{audio}</div>
    {['match', 'learn', 'listen'].includes(mode) && <div className="word-options">
      {mode === 'match' && <strong lang="en">{card.word}</strong>}
      <div>{options.map(text => <button lang="en" key={text} onClick={() => submit(text === card.meaning)}>{text}</button>)}</div>
    </div>}
    {mode === 'syllables' && <>
      <div className="word-slots" role="status" lang="en">{card.syllables.map((_, i) =>
        <span key={i}>{tiles[chosen[i]] || ' '}</span>)}</div>
      <div className="word-actions">{tiles.map((part, i) =>
        <button key={i} disabled={chosen.includes(i) || chosen.length === card.syllables.length} lang="en"
          onClick={() => choose([...chosen, i])}>{part}</button>)}</div>
      <div className="word-actions">
        <button disabled={!chosen.length} onClick={() => choose(chosen.slice(0, -1))}>{t('Undo', '復原')}</button>
        <button className="pilot-primary" disabled={chosen.length !== card.syllables.length}
          onClick={() => submit(chosen.map(i => tiles[i]).join('').toLowerCase() === card.word.toLowerCase())}>
          {t('Check syllables', '核對音節')}</button>
      </div>
    </>}
    {mode === 'spell' && personal && <div className="word-actions">
      {studying && <h3 lang="en">{card.syllables.join('·')}</h3>}
      <button type="button" onClick={() => {
        if (!studying) setGuess('')
        study(!studying)
      }}>{studying ? t('Hide and spell', '隱藏後拼寫') : t('Study the word', '先看單詞')}</button>
    </div>}
    {mode === 'spell' && !studying && <form onSubmit={event => { event.preventDefault(); submit(guess.trim().toLowerCase() === card.word.toLowerCase()) }}>
      <label>{t('Spelling', '拼寫')}<input ref={spelling} value={guess} onChange={e => setGuess(e.target.value)} required maxLength={60}
        spellCheck={false} autoCorrect="off" autoComplete="off" autoCapitalize="none" /></label>
      <button className="pilot-primary" disabled={!guess.trim()}>{t('Check spelling', '核對拼寫')}</button>
    </form>}
  </fieldset>
}
