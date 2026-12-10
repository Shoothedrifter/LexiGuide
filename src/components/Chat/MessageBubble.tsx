/**
 * 聊天气泡：AI 消息含 🔊 Replay（不可妥协规则 #1/#10）
 * 学生消息纯展示。无进入动画。
 */

import type { ChatMessage } from '../../hooks/useApp'

interface Props {
  message: ChatMessage
  onReplay: (text: string) => void
  speaking: boolean
}

export function MessageBubble({ message, onReplay, speaking }: Props) {
  const isAI = message.role === 'ai'
  return (
    <div className={isAI ? 'bubble bubble-ai' : 'bubble bubble-student'}>
      <p style={{ margin: 0 }}>{message.content}</p>
      {isAI && (
        <div className="bubble-header">
          <button
            type="button"
            className="btn-icon"
            aria-label="Replay this message"
            onClick={() => onReplay(message.content)}
            disabled={speaking}
            title="Replay"
          >
            🔊
          </button>
          <span className="bubble-name">{speaking ? 'Reading…' : 'LexiGuide'}</span>
        </div>
      )}
    </div>
  )
}
