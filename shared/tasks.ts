/**
 * LexiGuide 学习任务脚本
 * 依据：functions_uxui_specs.md §3 F2 / §4 会话流
 * MVP 内置阅读短文（F2 示例），Phase 2 开放自定义上传。
 * 所有任务文本均为 dyslexia-friendly：短句、常用词。
 */

import type { TaskType } from './contracts.ts'
export type { TaskType } from './contracts.ts'

export interface LearningTask {
  id: string
  type: TaskType
  title: string
  /** 学习材料（阅读短文 / 写作题目 / 词表） */
  content: string
  /** AI 开场白：朗读材料后抛出的第一个苏格拉底问题 */
  opening: string
}

/** 目标类型 → 展示（specs §3 F1：3-4 个大按钮） */
export const GOAL_OPTIONS: ReadonlyArray<{
  type: TaskType
  label: string
  emoji: string
}> = [
  { type: 'reading', label: 'Reading', emoji: '📖' },
  { type: 'writing', label: 'Writing', emoji: '✍️' },
  { type: 'vocabulary', label: 'Vocabulary', emoji: '📝' },
  { type: 'speaking', label: 'Speaking', emoji: '🗣️' },
] as const

/** MVP 内置任务库（每类 1 个，后续扩充） */
export const TASKS: Record<TaskType, LearningTask[]> = {
  reading: [
    {
      id: 'reading-01',
      type: 'reading',
      title: 'A New City',
      content: `Leo moved to a new city last month.
At first, he felt lost. The streets were big. The people walked fast.
One day, Leo found a small park near his school.
He sat on a bench and watched the birds.
An old man sat next to him. "New here?" the man asked.
"Yes," said Leo. "It is hard to make friends."
The man smiled. "The park is a good place to start."
Now Leo goes to the park every day. He is not afraid anymore.`,
      opening:
        "Let's read this story together. Listen carefully. What do you think this passage is mainly about?",
    },
  ],
  writing: [
    {
      id: 'writing-01',
      type: 'writing',
      title: 'My Best Day',
      content:
        'Write a short story about your best day this year. Where were you? What did you do? Who was with you?',
      opening:
        'What is your best day this year? Tell me about it. Where were you?',
    },
  ],
  vocabulary: [
    {
      id: 'vocab-01',
      type: 'vocabulary',
      title: 'Feeling Words',
      content: `happy · sad · angry · tired · afraid · excited · nervous · proud
Think about this word: "nervous".
When do you feel nervous?`,
      opening: 'Look at the first word: "happy". Can you use it in a sentence?',
    },
  ],
  speaking: [
    {
      id: 'speaking-01',
      type: 'speaking',
      title: 'Talk About Your Family',
      content:
        'Who is in your family? Tell me about one person. What is this person like?',
      opening: 'Who is in your family? You can speak or type.',
    },
  ],
}
