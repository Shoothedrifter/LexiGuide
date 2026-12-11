/**
 * 聊天输入栏：文本输入 + 🎤 Speak 语音输入 + 发送
 * 依据 specs §5 会话屏线框图
 */

import { useRef, useState } from 'react'

interface Props {
  onSend: (text: string) => void
  busy: boolean
  sttSupported: boolean
  sttListening: boolean
  sttProcessing: boolean
  onMicDown: () => void
  onMicUp: () => void
}

export function InputBar({
  onSend, busy, sttSupported, sttListening, sttProcessing, onMicDown, onMicUp,
}: Props) {
  const [text, setText] = useState('')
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
    <div
      style={{
        display: 'flex',
        gap: '0.6rem',
        alignItems: 'flex-end',
        paddingTop: '0.75rem',
        borderTop: '2px solid var(--muted)',
      }}
    >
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
        style={{ flex: 1, resize: 'none' }}
      />
      {sttSupported && (
        <button
          type="button"
          className={sttListening ? 'btn-primary' : 'btn-icon'}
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
