import { useEffect, useRef, useState } from 'react'

// The speech engine must explicitly identify an installed Cantonese voice.
// Never use the platform default, online voices or the English lesson's TTS service.
function localCantonese() {
  if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return
  const installed = window.speechSynthesis.getVoices().filter(voice => voice.localService === true)
  return installed.find(voice => /^yue(?:[-_]|$)/i.test(voice.lang))
    ?? installed.find(voice => /^zh[-_](?:Hant[-_])?HK$/i.test(voice.lang))
}

export function ChinesePassage({ lines, notes }: { lines: string[]; notes: string[] }) {
  const [available, setAvailable] = useState(false)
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

  return <section className="cn-passage" aria-label="練習原文">
    <div className="cn-actions">
      <button disabled={!available} onClick={() => speak(lines.join('\n'))}>粵語朗讀全文</button>
      {playing && <button onClick={stop}>停止朗讀</button>}
      {!available && <span role="status">未找到本機粵語語音，可直接閱讀下方原文。</span>}
      {failed && <span role="alert">本機朗讀暫時無法使用，請繼續閱讀原文。</span>}
    </div>
    <ol>{lines.map((line, index) => <li key={index}>
      <span lang={line.includes('聽日') ? 'yue-Hant' : 'zh-Hant'}>{line}</span>
      {available && <button aria-label={'粵語朗讀第 ' + (index + 1) + ' 句'} onClick={() => speak(line)}>聽讀</button>}
    </li>)}</ol>
    {!!notes.length && <details><summary>字詞注釋</summary>
      <ul>{notes.map(note => <li key={note}>{note}</li>)}</ul>
    </details>}
  </section>
}
