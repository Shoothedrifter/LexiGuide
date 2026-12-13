/**
 * 聊天气泡：AI 消息含 🔊 Replay（不可妥协规则 #1/#10）
 * 学生消息纯展示。无进入动画。
 */

import type { ChatMessage } from '../../hooks/useApp'
import type { MaterialCitation } from '../../../shared/contracts'
import type { PlaybackState } from '../../hooks/useTTS'
import { ChatAudioControl } from './ChatAudioControl'

interface Props {
  message: ChatMessage
  playbackPhase?: PlaybackState['phase']
  playbackEnabled: boolean
  onReplay: (message: ChatMessage) => void
  onStopPlayback: () => void
  onOpenCitation?: (citation: MaterialCitation) => void
}

export function MessageBubble({ message, playbackPhase, playbackEnabled, onReplay, onStopPlayback, onOpenCitation }: Props) {
  const isAI = message.role === 'ai'
  return (
    <div className={isAI ? 'bubble bubble-ai' : 'bubble bubble-student'}>
      <p style={{ margin: 0 }}>
        <span className="visually-hidden">{isAI ? 'LexiGuide. ' : 'You. '}</span>
        {message.content}
      </p>
      {isAI && (
        <div className="bubble-header chat-bubble-actions" aria-live="off">
          <ChatAudioControl
            target="message"
            phase={playbackPhase}
            enabled={playbackEnabled}
            onPlay={() => onReplay(message)}
            onStop={onStopPlayback}
          />
          {onOpenCitation && message.citations?.map(citation => (
            <button
              key={`${citation.materialId}:${citation.pageNumber}:${citation.segmentId}`}
              type="button"
              className="btn-secondary chat-source"
              aria-label={`View source: page ${citation.pageNumber}, passage ${citation.order}`}
              onClick={() => onOpenCitation(citation)}
            >
              Page {citation.pageNumber} · Passage {citation.order}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
