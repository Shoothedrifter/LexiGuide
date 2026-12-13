/**
 * 聊天气泡：AI 消息含 🔊 Replay（不可妥协规则 #1/#10）
 * 学生消息纯展示。无进入动画。
 */

import type { ChatMessage } from '../../hooks/useApp'
import type { PlaybackState } from '../../hooks/useTTS'
import { ChatAudioControl } from './ChatAudioControl'

interface Props {
  message: ChatMessage
  playbackPhase?: PlaybackState['phase']
  playbackEnabled: boolean
  onReplay: (message: ChatMessage) => void
  onStopPlayback: () => void
}

export function MessageBubble({ message, playbackPhase, playbackEnabled, onReplay, onStopPlayback }: Props) {
  const isAI = message.role === 'ai'
  return (
    <div className={isAI ? 'bubble bubble-ai' : 'bubble bubble-student'}>
      <p style={{ margin: 0 }}>
        <span className="visually-hidden">{isAI ? 'LexiGuide. ' : 'You. '}</span>
        {message.content}
      </p>
      {isAI && (
        <div className="bubble-header" aria-live="off">
          <ChatAudioControl
            target="message"
            phase={playbackPhase}
            enabled={playbackEnabled}
            onPlay={() => onReplay(message)}
            onStop={onStopPlayback}
          />
        </div>
      )}
    </div>
  )
}
