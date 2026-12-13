import type { Assessment } from '../../shared/contracts.ts'
export interface Judgement { student_answer: Assessment; leaks_answer: boolean }

export function parseJudgement(text: string): Judgement | null {
  try {
    const raw = text.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, '$1')
    const value = JSON.parse(raw)
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 2
      || !['correct', 'incorrect', 'unclear'].includes(value.student_answer) || typeof value.leaks_answer !== 'boolean') return null
    return {
      student_answer: value.student_answer,
      leaks_answer: value.leaks_answer,
    }
  } catch { return null }
}
