import type { PlaybackState } from '../../hooks/useTTS'

interface Props {
  target: 'task' | 'message'
  phase: PlaybackState['phase'] | undefined
  enabled: boolean
  onPlay: () => void
  onStop: () => void
}

const PLAYBACK_LABEL = {
  loading: 'Preparing audio…',
  playing: 'Reading…',
  unavailable: 'Audio unavailable',
} as const

export function ChatAudioControl({ target, phase, enabled, onPlay, onStop }: Props) {
  const active = phase === 'loading' || phase === 'playing'
  const subject = target === 'task' ? 'the task' : 'this message'
  const label = active ? `Stop reading ${subject}` : `Replay ${subject}`

  return (
    <div className="chat-audio-control" data-phase={phase}>
      <button
        type="button"
        className="btn-icon chat-audio-button"
        aria-label={label}
        title={label}
        onClick={active ? onStop : onPlay}
        disabled={!enabled && !active}
      >
        <span aria-hidden="true">{active ? '⏹' : '🔊'}</span>
      </button>
      <span className="chat-audio-label">{phase ? PLAYBACK_LABEL[phase] : 'Replay'}</span>
    </div>
  )
}
