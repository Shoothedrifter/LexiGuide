import type { Assessment, Difficulty } from '../../shared/contracts.ts'

const LEVELS: Difficulty[] = ['simpler', 'standard', 'harder']
/** 只统计连续的可判定回答；换方向从 ±1 重新开始。 */
export function adjustDifficulty(difficulty: Difficulty, streak: number, assessment: Assessment): { difficulty: Difficulty; streak: number } {
  if (assessment === 'unclear') return { difficulty, streak }
  const next = assessment === 'correct' ? Math.max(streak, 0) + 1 : Math.min(streak, 0) - 1
  if (Math.abs(next) < 3) return { difficulty, streak: next }
  const index = Math.max(0, Math.min(2, LEVELS.indexOf(difficulty) + Math.sign(next)))
  return { difficulty: LEVELS[index], streak: 0 }
}
export function simplifyDifficulty(difficulty: Difficulty): Difficulty {
  return LEVELS[Math.max(0, LEVELS.indexOf(difficulty) - 1)]
}
