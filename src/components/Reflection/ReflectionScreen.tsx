/**
 * 反思屏：3 个固定问题逐个作答（specs §3 F6）
 * 问题固定写死（不用 AI 生成），保证跨会话可比
 */

import { useTabDraft } from '../../hooks/useTabDraft'

interface Props {
  draftKey?: string
  draft?: string
  onDraftChange?: (text: string) => void
  busy?: boolean
  question: string
  index: number
  total: number
  onSubmit: (response: string) => void
  onSkip: () => void
  onQuestionMount?: (element: HTMLParagraphElement | null) => void
}

export function ReflectionScreen({ question, index, total, onSubmit, onSkip, draftKey, draft, onDraftChange, busy = false, onQuestionMount }: Props) {
  const [savedText, setSavedText] = useTabDraft(draftKey)
  const text = draft ?? savedText
  const setText = onDraftChange ?? setSavedText

  return (
    <div className="screen" style={{ justifyContent: 'center' }}>
      <div className="topbar">
        <h2 style={{ margin: 0 }}>📝 Reflection</h2>
        <button type="button" className="btn-secondary" disabled={busy} onClick={onSkip}>
          Skip
        </button>
      </div>

      {/* 静态进度：填充条，无动画 */}
      <div
        className="progress-static"
        role="progressbar"
        aria-valuenow={index}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-label={`Reflection question ${index + 1} of ${total}`}
      >
        <div style={{ width: `${(index / total) * 100}%` }} />
      </div>

      <p ref={onQuestionMount} tabIndex={onQuestionMount ? -1 : undefined} style={{ fontWeight: 'bold' }}>{question}</p>

      <div className="card form-stack screen-panel">
        <textarea
          rows={4}
          maxLength={500}
          disabled={busy}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Type your answer…"
          aria-label={question}
        />
        <button
          type="button"
          className="btn-primary"
          disabled={busy || !text.trim()}
          onClick={() => onSubmit(text)}
        >
          Next →
        </button>
      </div>
    </div>
  )
}
