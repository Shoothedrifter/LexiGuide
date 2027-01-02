import { Fragment, type Ref, useEffect, useRef, useState } from 'react'
import { glossary } from './ChinesePractice'

// The speech engine must explicitly identify an installed Cantonese voice.
// Never use the platform default, online voices or the English lesson's TTS service.
function localCantonese() {
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return
  const installed = window.speechSynthesis.getVoices().filter(voice => voice.localService === true)
  return installed.find(voice => /^yue(?:[-_]|$)/i.test(voice.lang))
    ?? installed.find(voice => /^zh[-_](?:Hant[-_])?HK$/i.test(voice.lang))
}

function useCantonese() {
  const [available, setAvailable] = useState(() => !!localCantonese())
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  const current = useRef<SpeechSynthesisUtterance>()

  useEffect(() => {
    const engine = window.speechSynthesis
    if (!engine) return
    function update() { setAvailable(!!localCantonese()) }
    function stopWhenHidden() {
      if (document.hidden) stop()
    }
    update()
    engine.addEventListener('voiceschanged', update)
    document.addEventListener('visibilitychange', stopWhenHidden)
    return () => {
      engine.removeEventListener('voiceschanged', update)
      document.removeEventListener('visibilitychange', stopWhenHidden)
      if (current.current) {
        current.current = undefined
        engine.cancel()
      }
    }
  }, [])

  function stop() {
    if (!current.current) return
    current.current = undefined
    window.speechSynthesis.cancel()
    setPlaying(false)
  }

  function speak(text: string) {
    stop()
    const voice = localCantonese()
    if (!voice) { setAvailable(false); return }
    setFailed(false)
    const utterance = new SpeechSynthesisUtterance(text.replaceAll('□', '空格'))
    utterance.voice = voice
    utterance.lang = voice.lang
    utterance.rate = 0.88
    utterance.onend = () => {
      if (current.current !== utterance) return
      current.current = undefined
      setPlaying(false)
    }
    function fail() {
      if (current.current !== utterance) return
      current.current = undefined
      setPlaying(false)
      setFailed(true)
    }
    utterance.onerror = fail
    current.current = utterance
    setPlaying(true)
    try { window.speechSynthesis.speak(utterance) } catch { fail() }
  }

  const status = <>
    {playing && <button onClick={stop}>停止朗讀</button>}
    {!available && <span className="cn-meta" role="status">未找到本機粵語語音，可按文字提示練習。</span>}
    {failed && <span role="alert">本機朗讀暫時無法使用，請繼續閱讀原文。</span>}
  </>
  return { available, speak, stop, status }
}

const words = new RegExp('(' + Object.keys(glossary).join('|') + ')', 'g')
const segmenter = typeof Intl.Segmenter === 'function' && new Intl.Segmenter('zh-Hant-HK', { granularity: 'word' })

function WordInfo({ term, close, voice }: {
  term: string; close: () => void; voice: ReturnType<typeof useCantonese>
}) {
  const popup = useRef<HTMLDialogElement>(null)
  const [sound, meaning, example] = glossary[term]
  useEffect(() => {
    const dialog = popup.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog className="cn-gloss" ref={popup} aria-labelledby="cn-term" onCancel={close}>
    <div className="cn-actions">
      <h2 id="cn-term">{term}</h2>
      <button aria-label="關閉詞語解釋" onClick={close}>×</button>
    </div>
    <p className="cn-meta">{sound}</p>
    <p>{meaning}</p>
    <p>{example}</p>
    <button disabled={!voice.available} onClick={() => voice.speak(term)}>聽發音</button>
    {voice.status}
  </dialog>
}

type PassageProps = {
  lines: string[]; notes?: string[]; selected?: number; select?: (line: number) => void
  classical?: boolean; first?: Ref<HTMLButtonElement>; confirm?: () => void
}

export function ChinesePassage({ lines, notes, select, selected, classical, first, confirm }: PassageProps) {
  const [spaced, setSpaced] = useState(false)
  const [wide, setWide] = useState(false)
  const [large, setLarge] = useState(!!classical)
  const [term, setTerm] = useState('')
  const voice = useCantonese()
  return <section className="cn-passage" aria-label="練習原文">
    <div className="cn-actions cn-toolbar">
      <button disabled={!voice.available} onClick={() => voice.speak(lines.join('\n'))}>粵語朗讀全文</button>
      {segmenter && <button aria-pressed={wide} onClick={() => setWide(!wide)}>加闊詞距</button>}
      <button aria-pressed={spaced} onClick={() => setSpaced(!spaced)}>加闊行距</button>
      <button aria-pressed={large} onClick={() => setLarge(!large)}>大字</button>
      {voice.status}
    </div>
    <ol data-large={large} data-spaced={spaced} data-wide={wide}>
      {lines.map((line, index) => <li key={index} className={selected === index + 1 ? 'cn-picked' : ''}>
        {select && <button ref={index === 0 ? first : undefined} className="cn-number" aria-pressed={selected === index + 1} aria-label={`選第 ${index + 1} 句`}
          onClick={() => select(index + 1)}>{index + 1}</button>}
        <span lang={line.includes('聽日') ? 'yue-Hant' : 'zh-Hant'}>{line.split(words).map((part, partIndex) => {
          if (!part) return null
          if (glossary[part]) return <button key={partIndex} className="cn-term" aria-haspopup="dialog"
            onClick={() => { voice.stop(); setTerm(part) }}>{part}</button>
          if (!wide || !segmenter) return part
          return <Fragment key={partIndex}>{[...segmenter.segment(part)].map(token =>
            token.segment + (token.isWordLike ? ' ' : '')).join('').replace(/ +([。，、；：！？])/g, '$1')}</Fragment>
        })}</span>
        {voice.available && <button className="cn-listen" aria-label={'粵語朗讀第 ' + (index + 1) + ' 句'}
          onClick={() => voice.speak(line)}>▷</button>}
        {confirm && selected === index + 1 && <button className="cn-jump" onClick={confirm}>前往核對</button>}
      </li>)}
    </ol>
    {!!notes?.length && <details><summary>字詞注釋</summary>
      <ul>{notes.map(note => <li key={note}>{note}</li>)}</ul>
    </details>}
    {term && <WordInfo term={term} close={() => { voice.stop(); setTerm('') }} voice={voice} />}
  </section>
}

export function Listen({ text, label = '聽發音' }: { text: string; label?: string }) {
  const voice = useCantonese()
  return <div className="cn-actions cn-audio">
    <button disabled={!voice.available} onClick={() => voice.speak(text)}>{label}</button>
    {voice.status}
  </div>
}
