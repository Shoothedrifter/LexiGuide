/**
 * 苏格拉底会话屏（核心）
 * - 顶栏：目标 banner + End Session
 * - 任务材料卡片（可 Replay 朗读）
 * - 聊天流（AI 自动播报 + Replay）
 * - I don't understand 常驻按钮（不可妥协规则 #10）
 * - 20 分钟软提醒（无倒计时动画）
 */

import { useEffect, useRef } from 'react'
import type { ChatMessage } from '../../hooks/useApp'
import { MessageBubble } from './MessageBubble'
import { InputBar } from './InputBar'

interface Props {
  taskTitle: string
  taskContent: string
  goalText: string
  difficulty: 'standard' | 'harder' | 'simpler'
  messages: ChatMessage[]
  busy: boolean
  timeCapReached: boolean
  onSend: (text: string) => void
  onReplay: (text: string) => void
  onDontUnderstand: () => void
  onEnd: () => void
  speaking: boolean
  sttSupported: boolean
  sttListening: boolean
  sttProcessing: boolean
  onMicDown: () => void
  onMicUp: () => void
  /** 最新 AI 消息（自动播报用） */
  lastAiContent: string | null
  onAutoPlay: (text: string) => void
}

const DIFFICULTY_LABEL = {
  standard: 'Normal level',
  harder: 'Challenge level',
  simpler: 'Guided level',
} as const

export function ChatScreen(props: Props) {
  const {
    taskTitle, taskContent, goalText, difficulty, messages, busy,
    timeCapReached, onSend, onReplay, onDontUnderstand, onEnd,
    speaking, sttSupported, sttListening, sttProcessing, onMicDown, onMicUp,
    lastAiContent, onAutoPlay,
  } = props

  // 自动播报最新 AI 消息（0.5s 延迟在 useTTS 内处理）
  const autoPlayed = useRef<string | null>(null)
  useEffect(() => {
    if (lastAiContent && autoPlayed.current !== lastAiContent) {
      autoPlayed.current = lastAiContent
      onAutoPlay(lastAiContent)
    }
  }, [lastAiContent, onAutoPlay])

  return (
    <div className="screen">
      {/* 顶栏：目标 + 结束 */}
      <div className="topbar">
        <div className="goal-banner">
          <span aria-hidden="true">📖</span>
          <span>Goal: {goalText}</span>
        </div>
        <button type="button" className="btn-secondary" disabled={busy} onClick={onEnd}>
          End Session
        </button>
      </div>

      {/* 难度徽标（教师可见信息，学生侧弱化措辞） */}
      <span className="badge" aria-label="Current level">
        {DIFFICULTY_LABEL[difficulty]}
      </span>

      {/* 学习材料卡片 */}
      <div className="card">
        <div className="topbar">
          <h3 style={{ margin: 0 }}>{taskTitle}</h3>
          <button
            type="button"
            className="btn-icon"
            aria-label="Replay the task"
            onClick={() => onReplay(`${taskTitle}. ${taskContent}`)}
            title="Replay task"
          >
            🔊
          </button>
        </div>
        <p style={{ whiteSpace: 'pre-line' }}>{taskContent}</p>
      </div>

      {/* 20 分钟软提醒（静态文案，无动画） */}
      {timeCapReached && (
        <div className="card" role="status">
          <p style={{ margin: 0 }}>
            You have been working for 20 minutes. Great effort! You can keep
            going, or tap End Session to reflect.
          </p>
        </div>
      )}

      {/* 聊天流 */}
      <div className="chat-log" aria-live="polite" aria-label="Conversation">
        {messages.map((m) => (
          <MessageBubble key={m.id} message={m} onReplay={onReplay} speaking={speaking} />
        ))}
        {busy && (
          <div className="bubble bubble-ai" aria-label="LexiGuide is thinking">
            <p style={{ margin: 0 }}>…</p>
          </div>
        )}
      </div>

      {/* I don't understand 常驻 */}
      <button
        type="button"
        className="btn-secondary"
        onClick={onDontUnderstand}
        disabled={busy}
        aria-label="I do not understand, simplify"
      >
        🙋 I don&apos;t understand
      </button>

      {/* 输入栏 */}
      <InputBar
        onSend={onSend}
        busy={busy}
        sttSupported={sttSupported}
        sttListening={sttListening}
        sttProcessing={sttProcessing}
        onMicDown={onMicDown}
        onMicUp={onMicUp}
      />
    </div>
  )
}
