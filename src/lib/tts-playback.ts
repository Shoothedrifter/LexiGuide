import { synthesize, type VoiceName } from './tts.ts'

export interface TTSOptions {
  rate: number
  enabled: boolean
  engine: 'cosyvoice' | 'system'
  voice: VoiceName
}

export interface PlaybackTarget {
  kind: 'message' | 'task' | 'preview'
  id: string
}

export interface PlaybackRequest {
  target: PlaybackTarget
  text: string
  voice?: VoiceName
  sampleUrl?: string
}

type Channel = 'cosyvoice' | 'google' | 'sample'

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
  }

  function finish(active: ActivePlayback, unavailable = false) {
    if (current !== active) return
    current = null
    dispose(active)
    onChange(unavailable ? { ...active.state, phase: 'unavailable' } : null)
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
      if (started) finish(active, true)
      else onFailure(error instanceof DOMException && error.name === 'NotAllowedError')
    }

    active.releaseMedia = release
    audio.onplaying = () => {
      if (current !== active || active.releaseMedia !== release || started) return
      started = true
      markPlaying(active, channel)
    }
    audio.onpause = () => { if (started) finish(active) }
    audio.onended = () => finish(active)
    audio.onerror = () => fail()
    schedule(active, START_TIMEOUT, fail)
    try {
      if (channel === 'sample') audio.playbackRate = active.rate
      void audio.play().catch(fail)
    } catch (error) {
      fail(error)
    }
  }

  function playGoogle(active: ActivePlayback) {
    const synth = window.speechSynthesis
    // Preserve the existing Google English fallback on browsers that provide it.
    const voice = synth?.getVoices().find(
      (candidate) => candidate.name.toLowerCase().includes('google') && candidate.lang === 'en-US',
    )
    if (!voice) {
      finish(active, true)
      return
    }
    const utterance = new SpeechSynthesisUtterance(active.request.text)
    utterance.rate = active.rate
    utterance.lang = 'en-US'
    utterance.voice = voice
    let started = false
    let ended = false
    utterance.onstart = () => {
      if (current !== active || started) return
      started = true
      markPlaying(active, 'google')
    }
    utterance.onend = () => {
      ended = true
      finish(active)
    }
    utterance.onerror = () => {
      ended = true
      finish(active, true)
    }
    active.releaseMedia = () => {
      utterance.onstart = null
      utterance.onend = null
      utterance.onerror = null
      if (!ended) synth.cancel()
    }
    schedule(active, START_TIMEOUT, () => finish(active, true))
    try {
      synth.speak(utterance)
    } catch {
      finish(active, true)
    }
  }

  async function playCosyVoice(active: ActivePlayback, retry: boolean) {
    function nextAttempt(blocked: boolean) {
      if (current !== active) return
      if (blocked) finish(active, true)
      else if (retry) schedule(active, 800, () => void playCosyVoice(active, false))
      else if (active.request.target.kind === 'preview') finish(active, true)
      else playGoogle(active)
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
    if (!options.enabled && !preview) return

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

    const begin = () => {
      if (preview && request.sampleUrl) {
        playAudio(active, 'sample', request.sampleUrl, () => finish(active, true))
      } else if (preview || options.engine === 'cosyvoice') {
        void playCosyVoice(active, true)
      } else {
        playGoogle(active)
      }
    }
    if (delay) schedule(active, delay, begin)
    else begin()
  }

  return { play, stop }
}
