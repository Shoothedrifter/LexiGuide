import type { Difficulty, TaskType } from '../../shared/contracts.ts'

/** 内容待 Cintia 教学审阅；模板不插入模型草稿、学生回答或材料中的答案。 */
export const FALLBACKS: Record<TaskType, Record<Difficulty, readonly string[]>> = {
  reading: {
    standard: ['What clues can you find in the text?', 'What makes you think that?'],
    harder: ['Could another reader see this differently?', 'What evidence supports your idea?'],
    simpler: ['Which word gives a clue?', 'What do you notice first?'],
  },
  writing: {
    standard: ['What would you like your reader to know?', 'Which detail could you add?'],
    harder: ['How could you make your idea clearer?', 'What might your reader wonder next?'],
    simpler: ['What happened first?', 'Which detail matters to you?'],
  },
  vocabulary: {
    standard: ['What clues could help you explore this word?', 'Where have you heard this word before?'],
    harder: ['How might the context change your understanding?', 'What other meaning could fit this context?'],
    simpler: ['Which word would you explore?', 'What clue can you find?'],
  },
  speaking: {
    standard: ['What would you like to share next?', 'Which detail would help your listener?'],
    harder: ['How could you explain your idea more clearly?', 'What might your listener ask next?'],
    simpler: ['What would you say first?', 'Who would you describe?'],
  },
}

export function chooseFallback(type: string, difficulty: string, previous?: string, turn = 0): string {
  const pool = FALLBACKS[type as TaskType]?.[difficulty as Difficulty]
  if (!pool) throw new Error('未知任务或难度，无法选择模板')
  const start = Math.abs(turn) % pool.length
  return pool.find((_, index) => index === start && pool[index] !== previous)
    ?? pool.find((text) => text !== previous)!
}
