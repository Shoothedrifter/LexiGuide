/**
 * useDifficulty — ±3 难度自适应
 * 依据：functions_uxui_specs.md §3 F5
 * 连对 3 → harder；连错 3 → simpler；触发后计数器归零
 */

import { useCallback, useRef, useState } from 'react'
import type { Difficulty } from '../prompts'

export function useDifficulty() {
  const [difficulty, setDifficulty] = useState<Difficulty>('standard')
  const counterRef = useRef(0)

  /**
   * 记录学生回答质量，返回是否触发了调整
   * wasCorrect = null（求答案/不知道）不计入
   */
  const record = useCallback(
    (wasCorrect: boolean | null): { changed: boolean; to: Difficulty } => {
      if (wasCorrect !== null) {
        counterRef.current += wasCorrect ? 1 : -1
      }
      let changed = false
      let next = difficulty
      if (counterRef.current >= 3) {
        next = difficulty === 'simpler' ? 'standard' : 'harder'
        changed = true
      } else if (counterRef.current <= -3) {
        next = difficulty === 'harder' ? 'standard' : 'simpler'
        changed = true
      }
      if (changed) {
        counterRef.current = 0
        setDifficulty(next)
      }
      return { changed, to: changed ? next : difficulty }
    },
    [difficulty]
  )

  /** "I don't understand" 按钮：立即降一档（specs §8 伦理 #7） */
  const simplifyNow = useCallback(() => {
    counterRef.current = 0
    setDifficulty((d) => (d === 'harder' ? 'standard' : 'simpler'))
  }, [])

  return { difficulty, record, simplifyNow }
}
