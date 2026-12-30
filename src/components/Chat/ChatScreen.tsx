import { useEffect, useRef, useState } from 'react'
import type { ChatMessage } from '../../hooks/useApp'
import type { MaterialCitation } from '../../../shared/contracts'
import type { PlaybackState } from '../../hooks/useTTS'
import { VOICE_OPTIONS, type VoiceName } from '../../lib/tts'
import { VOICE_CHARACTERS } from '../../lib/voice-characters'
import { BrandLogo } from '../Brand/BrandLogo'
import { VoiceCharacter } from '../VoiceCharacter/VoiceCharacter'
import { ChatAudioControl } from './ChatAudioControl'
import { MessageBubble } from './MessageBubble'
import { PageLink } from '../Student/StudentNav'
import { InputBar } from './InputBar'
import './chat.css'

interface Props {
  taskTitle: string
  onHeadingMount?: (heading: HTMLHeadingElement | null) => void
  taskContent: string
  goalText: string
  difficulty: 'standard' | 'harder' | 'simpler'
  messages: ChatMessage[]
  busy: boolean
  error: string | null
  retrying: boolean
  onRetry: () => void
  timeCapReached: boolean
  onSend: (text: string) => void
  onReplay: (message: ChatMessage) => void
  onPlayTask: () => void
  onOpenMaterial?: () => void
  onOpenCitation?: (citation: MaterialCitation) => void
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
  draftKey?: string
  answerDraft?: string
  onAnswerDraftChange?: (text: string) => void
}

const DIFFICULTY_LABEL = {
  standard: 'Normal level',
  harder: 'Challenge level',
  simpler: 'Guided level',
} as const

export function ChatScreen(props: Props) {
  const {
    taskTitle, onHeadingMount, taskContent, goalText, difficulty, messages, busy, error, retrying, onRetry,
    timeCapReached, onSend, onReplay, onPlayTask, onOpenMaterial, onOpenCitation, onStopPlayback, onDontUnderstand, onEnd,
    playback, voice, characterMotionEnabled, ttsEnabled,
    sttSupported, sttListening, sttProcessing, onMicDown, onMicUp, answerDraft, onAnswerDraftChange,
  } = props

  const [materialOpen, setMaterialOpen] = useState(false)
  const [canJumpToLatest, setCanJumpToLatest] = useState(false)
  const logRef = useRef<HTMLDivElement>(null)
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const log = logRef.current
    const end = endRef.current
    if (!log || !end) return
    const observer = new IntersectionObserver(([entry]) => {
      setCanJumpToLatest(!entry.isIntersecting)
    }, { root: log })
    observer.observe(end)
    return () => observer.disconnect()
  }, [])

  function jumpToLatest() {
    const log = logRef.current
    if (!log) return
    log.focus({ preventScroll: true })
    log.scrollTop = log.scrollHeight
  }

  const canPlayAudio = ttsEnabled && !sttListening && !sttProcessing
  const taskPlayback = playback?.target.kind === 'task' ? playback : null
  const messagePlayback = playback?.target.kind === 'message' ? playback : null
  const chatPlayback = taskPlayback ?? messagePlayback
  const taskActive = taskPlayback?.phase === 'loading' || taskPlayback?.phase === 'playing'
  const characterName = VOICE_OPTIONS.find((option) => option.key === voice)?.label
  const isReading = chatPlayback?.phase === 'playing'
  const usingGoogleFallback = voice !== null && isReading && chatPlayback.channel === 'google'
  const characterPlaybackId = isReading &&
    chatPlayback.channel === 'cosyvoice' && chatPlayback.voice === voice
    ? chatPlayback.requestId
    : null

  return (
    <main className="chat-screen" aria-label="Learning session">
      <header className="chat-topbar">
        <div className="chat-session">
          <div className="chat-session-title">
            <BrandLogo compactOnMobile />
            <h1 ref={onHeadingMount} tabIndex={onHeadingMount ? -1 : undefined}>{taskTitle}</h1>
            <span className="badge chat-level">{DIFFICULTY_LABEL[difficulty]}</span>
          </div>
          <p className="chat-goal"><strong>Goal:</strong> {goalText} · <PageLink href="#student-home">Pause session</PageLink></p>
        </div>
        <button type="button" className="btn-secondary chat-end" aria-label="End Session" disabled={busy} onClick={onEnd}>
          End<span className="chat-end-detail"> Session</span>
        </button>
      </header>

      <div className="chat-workspace">
        <aside className="chat-character" aria-label="Learning companion">
          <div className="chat-character-portrait" style={{ backgroundColor: voice ? VOICE_CHARACTERS[voice].backdrop : undefined }}>
            {voice ? (
              <VoiceCharacter
                voice={voice}
                motionEnabled={characterMotionEnabled}
                playbackId={characterPlaybackId}
              />
            ) : (
              <span aria-hidden="true">🔊</span>
            )}
          </div>
          <div className="chat-character-info">
            <h2 className="chat-character-name">{voice ? characterName : onOpenMaterial ? 'Device voice' : 'Google voice'}</h2>
            <span className="chat-character-state" role="status">
              {usingGoogleFallback ? 'Reading with Google voice' : isReading ? 'Reading aloud' : ''}
            </span>
          </div>
        </aside>

        <section className="chat-conversation" aria-labelledby="chat-heading">
          <header className="chat-conversation-header">
            <div className="chat-toolbar">
              <h2 id="chat-heading">Conversation</h2>
              <div className="chat-toolbar-actions">
                {!materialOpen && taskActive && (
                  <div className="chat-task-stop">
                    <ChatAudioControl
                      target="task"
                      phase={taskPlayback.phase}
                      enabled={canPlayAudio}
                      onPlay={onPlayTask}
                      onStop={onStopPlayback}
                    />
                  </div>
                )}
                {onOpenMaterial ? (
                  <button type="button" className="btn-secondary chat-material-toggle" onClick={onOpenMaterial}>Your material</button>
                ) : <button
                  type="button"
                  className="btn-secondary chat-material-toggle"
                  aria-label={materialOpen ? 'Back to chat' : 'Lesson material'}
                  aria-controls="chat-material"
                  aria-expanded={materialOpen}
                  onClick={() => setMaterialOpen(!materialOpen)}
                >
                  {materialOpen ? 'Back to chat' : <>Lesson<span className="chat-material-detail"> material</span></>}
                </button>}
              </div>
            </div>
            {timeCapReached && (
              <p className="chat-time-notice" role="status">20 minutes in. Keep going or end to reflect.</p>
            )}
            {error && (
              <div className="chat-error" role="alert">
                <p>{error}</p>
                <button type="button" className="btn-secondary" disabled={retrying} onClick={onRetry}>Try again</button>
              </div>
            )}
          </header>

          <div className="chat-history">
            <section id="chat-material" className="chat-material" aria-label="Lesson material" tabIndex={0} hidden={!materialOpen}>
              <p className="chat-material-goal"><strong>Goal:</strong> {goalText}</p>
              <p className="chat-material-text">{taskContent}</p>
              <ChatAudioControl
                target="task"
                phase={taskPlayback?.phase}
                enabled={canPlayAudio}
                onPlay={onPlayTask}
                onStop={onStopPlayback}
              />
            </section>
            <div
              ref={logRef}
              id="chat-log"
              className={`chat-log${materialOpen ? ' chat-log-covered' : ''}`}
              role="log"
              aria-label="Conversation"
              aria-hidden={materialOpen || undefined}
              tabIndex={0}
            >
              <div className="chat-log-content">
                {messages.map((message) => (
                  <MessageBubble
                    key={message.id}
                    message={message}
                    playbackPhase={messagePlayback?.target.id === message.id ? messagePlayback.phase : undefined}
                    playbackEnabled={canPlayAudio}
                    onReplay={onReplay}
                    onStopPlayback={onStopPlayback}
                    onOpenCitation={onOpenCitation}
                  />
                ))}
                {busy && (
                  <div className="bubble bubble-ai" aria-label="LexiGuide is thinking">
                    <p style={{ margin: 0 }}>…</p>
                  </div>
                )}
              </div>
              <div ref={endRef} className="chat-log-end" aria-hidden="true" />
            </div>
          </div>

          <footer className="chat-composer">
            <div className="chat-composer-actions">
              <button
                type="button"
                className="btn-secondary"
                onClick={onDontUnderstand}
                disabled={busy}
                aria-label="I do not understand, simplify"
              >
                I don&apos;t understand
              </button>
              {!materialOpen && canJumpToLatest && (
                <button
                  type="button"
                  className="btn-secondary chat-latest"
                  aria-label="Latest message"
                  aria-controls="chat-log"
                  onClick={jumpToLatest}
                >
                  <span aria-hidden="true">↓</span> Latest
                </button>
              )}
            </div>
            <InputBar
              onSend={onSend}
              busy={busy}
              sttSupported={sttSupported}
              sttListening={sttListening}
              sttProcessing={sttProcessing}
              onMicDown={onMicDown}
              onMicUp={onMicUp}
              draftKey={props.draftKey}
              draft={answerDraft}
              onDraftChange={onAnswerDraftChange}
            />
          </footer>
        </section>
      </div>
    </main>
  )
}
