/**
 * 苏格拉底会话屏（核心）
 * - 顶栏：目标 banner + End Session
 * - 任务材料卡片（可 Replay 朗读）
 * - 聊天流（AI 自动播报 + Replay）
 * - I don't understand 常驻按钮（不可妥协规则 #10）
 * - 20 分钟软提醒（无倒计时动画）
 */

import type { ChatMessage } from '../../hooks/useApp'
import type { PlaybackState } from '../../hooks/useTTS'
import { VOICE_OPTIONS, type VoiceName } from '../../lib/tts'
import { VoiceCharacter } from '../VoiceCharacter/VoiceCharacter'
import { ChatAudioControl } from './ChatAudioControl'
import { MessageBubble } from './MessageBubble'
import { InputBar } from './InputBar'
import './chat.css'

interface Props {
  taskTitle: string
  taskContent: string
  goalText: string
  difficulty: 'standard' | 'harder' | 'simpler'
  messages: ChatMessage[]
  busy: boolean
  timeCapReached: boolean
  onSend: (text: string) => void
  onReplay: (message: ChatMessage) => void
  onPlayTask: () => void
  onStopPlayback: () => void
  onDontUnderstand: () => void
  onEnd: () => void
  playback: PlaybackState | null
  voice: VoiceName | null
  characterMotionEnabled: boolean
  ttsEnabled: boolean
  sttSupported: boolean
  sttListening: boolean
  sttProcessing: boolean
  onMicDown: () => void
  onMicUp: () => void
}

const DIFFICULTY_LABEL = {
  standard: 'Normal level',
  harder: 'Challenge level',
  simpler: 'Guided level',
} as const

export function ChatScreen(props: Props) {
  const {
    taskTitle, taskContent, goalText, difficulty, messages, busy,
    timeCapReached, onSend, onReplay, onPlayTask, onStopPlayback, onDontUnderstand, onEnd,
    playback, voice, characterMotionEnabled, ttsEnabled,
    sttSupported, sttListening, sttProcessing, onMicDown, onMicUp,
  } = props

  const canPlayAudio = ttsEnabled && !sttListening && !sttProcessing
  const taskPlayback = playback?.target.kind === 'task' ? playback : null
  const messagePlayback = playback?.target.kind === 'message' ? playback : null
  const chatPlayback = taskPlayback ?? messagePlayback
  const characterName = VOICE_OPTIONS.find((option) => option.key === voice)?.label
  const playingGoogle = chatPlayback?.phase === 'playing' && chatPlayback.channel === 'google'
  const characterPlaybackId = chatPlayback?.phase === 'playing' &&
    chatPlayback.channel === 'cosyvoice' && chatPlayback.voice === voice
    ? chatPlayback.requestId
    : null

  return (
    <div className="screen chat-screen">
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
        <div className="topbar chat-task-header">
          <h3>{taskTitle}</h3>
          <ChatAudioControl
            target="task"
            phase={taskPlayback?.phase}
            enabled={canPlayAudio}
            onPlay={onPlayTask}
            onStop={onStopPlayback}
          />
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

      <div className="chat-conversation">
        {voice && (
          <div className="chat-character">
            <div className="chat-character-portrait">
              {playingGoogle ? (
                <span aria-hidden="true">🔊</span>
              ) : (
                <VoiceCharacter
                  voice={voice}
                  motionEnabled={characterMotionEnabled}
                  playbackId={characterPlaybackId}
                />
              )}
            </div>
            <span className="chat-character-name">{playingGoogle ? 'Google voice' : characterName}</span>
          </div>
        )}
        <div className="chat-log" aria-live="polite" aria-label="Conversation">
          {messages.map((message) => (
            <MessageBubble
              key={message.id}
              message={message}
              playbackPhase={messagePlayback?.target.id === message.id ? messagePlayback.phase : undefined}
              playbackEnabled={canPlayAudio}
              onReplay={onReplay}
              onStopPlayback={onStopPlayback}
            />
          ))}
          {busy && (
            <div className="bubble bubble-ai" aria-label="LexiGuide is thinking">
              <p style={{ margin: 0 }}>…</p>
            </div>
          )}
        </div>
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
