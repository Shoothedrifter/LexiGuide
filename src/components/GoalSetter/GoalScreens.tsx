/**
 * 目标设定两步屏
 * Step 1（goal-type）：4 个大按钮（specs §3 F1）
 * Step 2（goal-detail）：AI 引导细化 → 确认
 */

import { useState } from 'react'
import { GOAL_OPTIONS, type TaskType } from '../../lib/tasks'

interface TypeProps {
  onChoose: (t: TaskType) => void
  onBack: () => void
}

export function GoalTypeScreen({ onChoose, onBack }: TypeProps) {
  return (
    <div className="screen">
      <div className="topbar">
        <h2 style={{ margin: 0 }}>What do you want to work on today?</h2>
        <button type="button" className="btn-secondary" onClick={onBack}>
          ← Back
        </button>
      </div>
      <div className="choice-grid" role="list">
        {GOAL_OPTIONS.map((g) => (
          <button
            key={g.type}
            type="button"
            className="btn-secondary choice-btn"
            role="listitem"
            onClick={() => onChoose(g.type)}
          >
            <span className="emoji" aria-hidden="true">{g.emoji}</span>
            <span>{g.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

interface DetailProps {
  goalLabel: string
  taskTitle: string
  onConfirm: (text: string) => void
  onBack: () => void
}

const HINTS: Record<TaskType, string> = {
  reading: 'I want to understand the main idea of the story',
  writing: 'I want to write about my best day clearly',
  vocabulary: 'I want to use feeling words in sentences',
  speaking: 'I want to talk about my family without fear',
}

export function GoalDetailScreen({ goalLabel, taskTitle, onConfirm, onBack }: DetailProps) {
  const [text, setText] = useState('')
  const hint = HINTS[(Object.keys(HINTS) as TaskType[]).find(
    (k) => HINTS[k] && k === taskTypeFromLabel(goalLabel)
  ) ?? 'reading']

  return (
    <div className="screen">
      <div className="topbar">
        <h2 style={{ margin: 0 }}>What specifically do you want to improve?</h2>
        <button type="button" className="btn-secondary" onClick={onBack}>
          ← Back
        </button>
      </div>
      <p>
        Great choice! Today&apos;s task is <strong>{taskTitle}</strong>.
        What is your goal for this session?
      </p>
      <div className="form-stack">
        <textarea
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`Example: ${hint}`}
          aria-label="Your goal for this session"
        />
        <button
          type="button"
          className="btn-primary"
          disabled={!text.trim()}
          onClick={() => onConfirm(text.trim())}
        >
          Set my goal
        </button>
      </div>
    </div>
  )
}

function taskTypeFromLabel(label: string): TaskType | null {
  const found = GOAL_OPTIONS.find((g) => g.label === label)
  return found?.type ?? null
}
