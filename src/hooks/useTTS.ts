import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPlaybackController, type PlaybackRequest, type PlaybackState, type TTSOptions } from '../lib/tts-playback'

export type { PlaybackOutcome, PlaybackRequest, PlaybackState, PlaybackTarget, TTSOptions } from '../lib/tts-playback'

export function useTTS(options: TTSOptions) {
  const [playback, setPlayback] = useState<PlaybackState | null>(null)
  const [controller] = useState(() => createPlaybackController(setPlayback))
  const optionsRef = useRef(options)
  const { rate, enabled, engine, voice } = options

  useLayoutEffect(() => {
    const previous = optionsRef.current
    optionsRef.current = { rate, enabled, engine, voice }
    if (previous.enabled !== enabled || previous.engine !== engine || previous.voice !== voice) {
      controller.stop()
    }
  }, [controller, rate, enabled, engine, voice])

  const localOnly = import.meta.env.VITE_WADE_DEMO === '1'
  const speak = useCallback((request: PlaybackRequest) => {
    controller.play(localOnly ? { ...request, localSpeechOnly: true } : request, optionsRef.current)
  }, [controller, localOnly])

  const speakAuto = useCallback((request: PlaybackRequest) => {
    controller.play(localOnly ? { ...request, localSpeechOnly: true } : request, optionsRef.current, 500)
  }, [controller, localOnly])

  useEffect(() => {
    // Chrome can populate the list asynchronously after its first query.
    window.speechSynthesis?.getVoices()
    return controller.stop
  }, [controller])

  return { playback, speak, speakAuto, stop: controller.stop }
}
