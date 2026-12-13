import { useEffect, useRef, useState } from 'react'
import type { VoiceName } from '../../lib/tts'
import { VOICE_CHARACTERS } from '../../lib/voice-characters'
import './voice-character.css'

interface Props {
  voice: VoiceName
  className?: string
  motionEnabled?: boolean
  playbackId?: number | null
}

export function VoiceCharacter({ voice, className, motionEnabled = false, playbackId = null }: Props) {
  const lastStarted = useRef<number | null>(null)
  const [motionId, setMotionId] = useState<number | null>(null)

  useEffect(() => {
    if (playbackId === null || playbackId === lastStarted.current) {
      if (!motionEnabled || playbackId === null) setMotionId(null)
      return
    }

    lastStarted.current = playbackId
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (!motionEnabled || preference.matches) return

    setMotionId(playbackId)
    const clear = () => setMotionId(null)
    preference.addEventListener('change', clear)
    const reset = window.setTimeout(clear, 300)
    return () => {
      preference.removeEventListener('change', clear)
      window.clearTimeout(reset)
    }
  }, [motionEnabled, playbackId])

  const moving = motionEnabled && motionId !== null && motionId === playbackId
  return (
    <img
      src={VOICE_CHARACTERS[voice].portrait}
      width={384}
      height={384}
      alt=""
      className={className ? `voice-character ${className}` : 'voice-character'}
      data-voice-character={voice}
      data-speaking-motion={moving || undefined}
      onAnimationEnd={() => setMotionId(null)}
    />
  )
}
