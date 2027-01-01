import { synthesize, type VoiceName } from './tts.ts'

export interface TTSOptions {
  rate: number
  enabled: boolean
  engine: 'cosyvoice' | 'system'
  voice: VoiceName
}

export interface PlaybackTarget {
  kind: 'message' | 'task' | 'preview' | 'material'
  id: string
}

export type PlaybackOutcome = 'ended' | 'stopped' | 'unavailable'

export interface PlaybackRequest {
  target: PlaybackTarget
  text: string
  voice?: VoiceName
  sampleUrl?: string
  localSpeechOnly?: boolean
  onProgress?: (elapsedSeconds: number) => void
  lang?: string
  onFinish?: (outcome: PlaybackOutcome) => void
}

type Channel = 'cosyvoice' | 'google' | 'sample' | 'local'

export interface PlaybackState {
  target: PlaybackTarget
  phase: 'loading' | 'playing' | 'unavailable'
  voice: VoiceName
  channel: Channel | null
  requestId: number
}

interface ActivePlayback {
  request: PlaybackRequest
  rate: number
  state: PlaybackState
  controller: AbortController
  timer?: number
  releaseMedia?: () => void
}

// A browser can leave its media request pending without sending a start event.
const START_TIMEOUT = 8_000
const PREMIUM_VOICE = /\b(premium|natural|neural)\b/i
const ENHANCED_VOICE = /\b(enhanced|high[- ]quality)\b/i
const VOICE_QUALITY_SUFFIX = /\s*\((?:premium|natural|neural|enhanced|high[- ]quality)\)\s*$/i
// macOS includes musical and character effects in the same installed voice list as reading voices.
const NOVELTY_VOICES = new Set([
  'albert', 'bad news', 'bahh', 'bells', 'boing', 'bubbles', 'cellos', 'deranged',
  'good news', 'hysterical', 'jester', 'organ', 'pipe organ', 'superstar',
  'trinoids', 'whisper', 'wobble', 'zarvox',
])

function speechLocale(tag: string): { tag: string; language: string } | undefined {
  try {
    const locale = new Intl.Locale(tag.trim().replaceAll('_', '-'))
    // Platforms can register their Cantonese packs using either a yue or a Hong Kong/Macau Chinese tag.
    const cantonese = locale.language === 'yue'
      || (locale.language === 'zh' && (locale.region === 'HK' || locale.region === 'MO'))
    const language = cantonese ? 'yue' : locale.language === 'cmn' ? 'zh' : locale.language
    return { tag: locale.baseName, language }
  } catch {
    return undefined
  }
}

// Chinese UI help is Cantonese. Never let the browser select an unlisted default voice.
export function resolveHelpAudio(lang: string, voices: readonly SpeechSynthesisVoice[], preference?: VoiceName) {
  const requestedTag = lang === 'zh' ? 'zh-HK' : lang
  return chooseLocalVoice(voices, requestedTag, preference) ?? null
}

function chooseLocalVoice(voices: readonly SpeechSynthesisVoice[], lang: string, preference?: VoiceName) {
  const requested = speechLocale(lang)
  if (!requested?.language || requested.language === 'und') return undefined

  const matching = voices.flatMap(voice => {
    if (voice.localService !== true) return []
    const locale = speechLocale(voice.lang)
    if (locale?.language !== requested.language) return []

    const name = voice.name.replace(VOICE_QUALITY_SUFFIX, '').trim().toLowerCase()
    if (NOVELTY_VOICES.has(name.split(' (', 1)[0])) return []
    const label = `${voice.name} ${voice.voiceURI ?? ''}`
    const quality = PREMIUM_VOICE.test(label) ? 2 : ENHANCED_VOICE.test(label) ? 1 : 0
    return [{
      voice,
      preferred: Number(name === preference),
      quality,
      exactLocale: Number(locale.tag === requested.tag),
      commonReader: Number(locale.tag === 'en-US' && name === 'samantha'),
    }]
  })

  return matching.sort((a, b) => b.preferred - a.preferred
    || b.quality - a.quality
    || b.exactLocale - a.exactLocale
    || Number(b.voice.default === true) - Number(a.voice.default === true)
    || b.commonReader - a.commonReader)[0]?.voice
}

export function createPlaybackController(onChange: (state: PlaybackState | null) => void) {
  let current: ActivePlayback | null = null
  let requestId = 0

  function clearTimer(active: ActivePlayback) {
    window.clearTimeout(active.timer)
    active.timer = undefined
  }

  function schedule(active: ActivePlayback, delay: number, callback: () => void) {
    clearTimer(active)
    active.timer = window.setTimeout(() => {
      active.timer = undefined
      if (current === active) callback()
    }, delay)
  }

  function releaseMedia(active: ActivePlayback) {
    clearTimer(active)
    const release = active.releaseMedia
    active.releaseMedia = undefined
    release?.()
  }

  function dispose(active: ActivePlayback) {
    active.controller.abort()
    releaseMedia(active)
  }

  function stop() {
    const active = current
    current = null
    if (active) dispose(active)
    onChange(null)
    active?.request.onFinish?.('stopped')
  }

  function finish(active: ActivePlayback, outcome: PlaybackOutcome) {
    if (current !== active) return
    current = null
    dispose(active)
    onChange(outcome === 'unavailable' ? { ...active.state, phase: 'unavailable' } : null)
    active.request.onFinish?.(outcome)
  }

  function markPlaying(active: ActivePlayback, channel: Channel) {
    clearTimer(active)
    active.state = { ...active.state, phase: 'playing', channel }
    onChange(active.state)
  }

  function playAudio(
    active: ActivePlayback,
    channel: 'cosyvoice' | 'sample',
    url: string,
    onFailure: (blocked: boolean) => void,
  ) {
    let audio: HTMLAudioElement
    try {
      audio = new Audio(url)
    } catch {
      if (channel === 'cosyvoice') URL.revokeObjectURL(url)
      onFailure(false)
      return
    }

    let started = false
    function release() {
      audio.onplaying = null
      audio.onended = null
      audio.onpause = null
      audio.onerror = null
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      if (channel === 'cosyvoice') URL.revokeObjectURL(url)
    }
    function fail(error?: unknown) {
      if (current !== active || active.releaseMedia !== release) return
      releaseMedia(active)
      if (started) finish(active, 'unavailable')
      else onFailure(error instanceof DOMException && error.name === 'NotAllowedError')
    }

    active.releaseMedia = release
    audio.onplaying = () => {
      if (current !== active || active.releaseMedia !== release || started) return
      started = true
      markPlaying(active, channel)
    }
    // Browsers also dispatch pause when media reaches the end, before ended.
    audio.onpause = () => { if (started && !audio.ended) finish(active, 'stopped') }
    audio.onended = () => finish(active, 'ended')
    audio.onerror = () => fail()
    schedule(active, START_TIMEOUT, fail)
    try {
      if (channel === 'sample') audio.playbackRate = active.rate
      void audio.play().catch(fail)
    } catch (error) {
      fail(error)
    }
  }

  function playBrowserSpeech(active: ActivePlayback, channel: 'google' | 'local') {
    const synth = window.speechSynthesis
    const voices = synth?.getVoices() ?? []
    let voice: SpeechSynthesisVoice | undefined
    if (channel === 'local') {
      voice = resolveHelpAudio(active.request.lang ?? 'en-US', voices, active.state.voice) ?? undefined
    } else {
      // Preserve the existing Google English fallback for lesson and tutor speech.
      voice = voices.find(candidate => candidate.name.toLowerCase().includes('google') && candidate.lang === 'en-US')
    }
    if (!voice || typeof SpeechSynthesisUtterance !== 'function') {
      finish(active, 'unavailable')
      return
    }
    const utterance = new SpeechSynthesisUtterance(active.request.text)
    utterance.rate = active.rate
    utterance.lang = channel === 'local' ? voice.lang.trim().replaceAll('_', '-') : voice.lang
    utterance.voice = voice
    let started = false
    let ended = false
    utterance.onstart = () => {
      if (current !== active || started) return
      started = true
      markPlaying(active, channel)
    }
    utterance.onboundary = event => {
      if (started && current === active) active.request.onProgress?.(event.elapsedTime)
    }
    utterance.onend = () => {
      ended = true
      finish(active, 'ended')
    }
    utterance.onerror = () => {
      ended = true
      finish(active, 'unavailable')
    }
    active.releaseMedia = () => {
      utterance.onstart = null
      utterance.onboundary = null
      utterance.onend = null
      utterance.onerror = null
      if (!ended) synth.cancel()
    }
    schedule(active, START_TIMEOUT, () => finish(active, 'unavailable'))
    try {
      synth.speak(utterance)
    } catch {
      finish(active, 'unavailable')
    }
  }

  async function playCosyVoice(active: ActivePlayback, retry: boolean) {
    function nextAttempt(blocked: boolean) {
      if (current !== active) return
      if (blocked) finish(active, 'unavailable')
      else if (retry) schedule(active, 800, () => void playCosyVoice(active, false))
      else if (active.request.target.kind === 'preview') finish(active, 'unavailable')
      else playBrowserSpeech(active, 'google')
    }
    try {
      const blob = await synthesize(
        active.request.text, active.state.voice, active.rate, active.controller.signal,
      )
      if (current !== active) return
      playAudio(active, 'cosyvoice', URL.createObjectURL(blob), nextAttempt)
    } catch {
      nextAttempt(false)
    }
  }

  function play(request: PlaybackRequest, options: TTSOptions, delay = 0) {
    const preview = request.target.kind === 'preview'
    if (!options.enabled && !preview) {
      request.onFinish?.('unavailable')
      return
    }

    const previous = current
    const active: ActivePlayback = {
      request,
      rate: Math.min(1.2, Math.max(0.8, options.rate)),
      controller: new AbortController(),
      state: {
        target: request.target,
        phase: 'loading',
        voice: request.voice ?? options.voice,
        channel: null,
        requestId: ++requestId,
      },
    }
    current = active
    if (previous) dispose(previous)
    onChange(active.state)
    previous?.request.onFinish?.('stopped')
    if (current !== active) return

    const begin = () => {
      if (request.localSpeechOnly) {
        playBrowserSpeech(active, 'local')
      } else if (preview && request.sampleUrl) {
        playAudio(active, 'sample', request.sampleUrl, () => finish(active, 'unavailable'))
      } else if (preview || options.engine === 'cosyvoice') {
        void playCosyVoice(active, true)
      } else {
        playBrowserSpeech(active, 'google')
      }
    }
    if (delay) schedule(active, delay, begin)
    else begin()
  }

  return { play, stop }
}
