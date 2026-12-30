/**
 * 聊天输入栏：文本输入 + 🎤 Speak 语音输入 + 发送
 * 依据 specs §5 会话屏线框图
 */

import { useRef } from 'react'
import { useTabDraft } from '../../hooks/useTabDraft'

interface Props {
  onSend: (text: string) => void
  busy: boolean
  sttSupported: boolean
  sttListening: boolean
  sttProcessing: boolean
  onMicDown: () => void
  onMicUp: () => void
  draftKey?: string
  draft?: string
  onDraftChange?: (text: string) => void
}

export function InputBar({
  onSend, busy, sttSupported, sttListening, sttProcessing, onMicDown, onMicUp, draftKey, draft, onDraftChange,
}: Props) {
  const [localText, setLocalText] = useTabDraft(draftKey)
  const text = draft ?? localText
  const setText = onDraftChange ?? setLocalText
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const submit = () => {
    const t = text.trim()
    if (!t || busy) return
    onSend(t)
    setText('')
    inputRef.current?.focus()
  }

  const micLabel = sttProcessing
    ? 'Listening…'
    : sttListening
      ? 'Tap to finish'
      : 'Speak'

  return (
    <div className="chat-input">
      <textarea
        ref={inputRef}
        rows={2}
        maxLength={500}
        value={text}
        placeholder={busy ? 'LexiGuide is thinking…' : sttProcessing ? '…' : 'Type your answer…'}
        aria-label="Type your answer"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            submit()
          }
        }}
        disabled={busy}
      />
      {sttSupported && (
        <button
          type="button"
          className={`chat-mic ${sttListening ? 'btn-primary' : 'btn-icon'}`}
          aria-label={micLabel}
          aria-pressed={sttListening}
          title={micLabel}
          disabled={busy || sttProcessing}
          onMouseDown={onMicDown}
          onMouseUp={onMicUp}
          onTouchStart={onMicDown}
          onTouchEnd={onMicUp}
        >
          {sttProcessing ? '⏳' : sttListening ? '⏹️' : '🎤'}
        </button>
      )}
      <button
        type="button"
        className="btn-primary"
        onClick={submit}
        disabled={busy || !text.trim()}
      >
        Send
      </button>
    </div>
  )
}
