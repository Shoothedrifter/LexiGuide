import type { Assessment } from '../../shared/contracts.ts'
export interface Judgement { student_answer: Assessment; leaks_answer: boolean }
interface MaterialJudgement extends Judgement { grounded: boolean }

function parse(text: string, fieldCount: number): (Judgement & { grounded?: unknown }) | null {
  try {
    const raw = text.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, '$1')
    const value = JSON.parse(raw)
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== fieldCount
      || !['correct', 'incorrect', 'unclear'].includes(value.student_answer) || typeof value.leaks_answer !== 'boolean') return null
    return {
      student_answer: value.student_answer,
      leaks_answer: value.leaks_answer,
      ...(fieldCount === 3 && typeof value.grounded === 'boolean' ? { grounded: value.grounded } : {}),
    }
  } catch { return null }
}

export function parseJudgement(text: string): Judgement | null {
  return parse(text, 2)
}

export function parseMaterialJudgement(text: string): MaterialJudgement | null {
  const value = parse(text, 3)
  return value && typeof value.grounded === 'boolean' ? { ...value, grounded: value.grounded } : null
}
