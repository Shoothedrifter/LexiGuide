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
  onToggleSTT: () => void
}

export function InputBar({ onSend, busy, sttSupported, sttListening, onToggleSTT }: Props) {
  const [text, setText] = useState('')
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const submit = () => {
    const t = text.trim()
    if (!t || busy) return
    onSend(t)
    setText('')
    inputRef.current?.focus()
  }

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
        value={text}
        placeholder={busy ? 'LexiGuide is thinking…' : 'Type your answer…'}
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
          className="btn-icon"
          aria-label={sttListening ? 'Stop speaking' : 'Speak your answer'}
          aria-pressed={sttListening}
          onClick={onToggleSTT}
          title="Speak"
        >
          {sttListening ? '⏹️' : '🎤'}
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
