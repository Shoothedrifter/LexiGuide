/**
 * LexiGuide LLM 服务层
 *
 * 设计：
 * - MVP 阶段使用 MockSocraticLLM（无 API key 也能完整跑通会话流）
 * - 接入真实 GPT 时实现同接口 SocraticLLM，切换无需改 UI 代码
 * - Mock 严格模拟 specs §6 约束：永不直接给答案，只提问；一次一问 ≤10 词
 */

import {
  buildSystemPrompt,
  type Difficulty,
} from '../prompts'
import type { LearningTask } from './tasks'

/** 组装好的系统提示词（真实 API 接入时使用；Mock 亦遵循同一约束） */
export const systemPromptFor = buildSystemPrompt

export interface ChatTurn {
  role: 'ai' | 'student'
  content: string
}

export interface LLMRequest {
  task: LearningTask
  goalText: string
  difficulty: Difficulty
  history: ChatTurn[]
}

export interface LLMResponse {
  text: string
  /** 教师端对上次学生回答的质量评估（供 ±3 计数器使用） */
  wasCorrect: boolean | null
}

export interface SocraticLLM {
  /** 生成下一句苏格拉底提问 */
  respond(req: LLMRequest): Promise<LLMResponse>
}

/* ============================================================
   Mock 实现：规则驱动的苏格拉底对话引擎
   ============================================================ */

/**
 * 学生回答质量粗评（教师代理）：
 * - 空回答/不知道 → null（不计入难度计数）
 * - 有实质内容、命中任务关键词 → correct
 * - 其余 → needs support
 */
function assessStudent(text: string, task: LearningTask): boolean | null {
  const t = text.trim().toLowerCase()
  if (!t || /^(i don'?t know|idk|no idea|\?+|dunno)\b/.test(t)) return null
  if (t.split(/\s+/).length < 2) return false
  // 关键词命中：任务内容中出现的实义词
  const words = new Set(
    task.content
      .toLowerCase()
      .split(/[^a-z']+/)
      .filter((w) => w.length > 3)
  )
  const overlap = t
    .split(/[^a-z']+/)
    .some((w) => words.has(w))
  return overlap || t.split(/\s+/).length >= 6
}

/** 苏格拉底追问库：按难度分层，全部 ≤10 词、一次一问 */
const FOLLOWUPS = {
  standard: [
    'Can you find that idea in the text?',
    'What makes you think that?',
    'Can you say more about that?',
    'Where in the story do you see this?',
    'How does the character feel here? Why?',
    'Can you point to another example?',
    'What happened just before this part?',
    'How would you feel in his place?',
  ],
  harder: [
    'Why did the writer choose that word?',
    'What is the deeper meaning here?',
    'Can you explain your reasoning step by step?',
    'What does the author want us to feel?',
    'Is there another way to see this?',
  ],
  simpler: [
    'Look at the first line. What do you see?',
    'The story says Leo felt lost. Why?',
    'Take your time. Try one sentence.',
    'Here is a hint. What does "lost" mean?',
    'Shall we read the next line together?',
  ],
} as const

/** 学生直接求答案时的回应（永不给答案——不可妥协规则 #2） */
const DEFLECT = [
  'Good question! What do you think it means?',
  'I cannot say. But you can find it. Where could you look?',
  'Let us work it out together. What clues do you see?',
  'Try a guess first. I will help you check it.',
]

/** 鼓励语（前缀，≤6 词） */
const PRAISE = ['Good thinking!', 'Nice try!', 'You are close.', 'Good start!', 'I like that idea.']

function pick<T>(arr: readonly T[], seed: number): T {
  return arr[Math.abs(seed) % arr.length]
}

export class MockSocraticLLM implements SocraticLLM {
  private turn = 0

  async respond(req: LLMRequest): Promise<LLMResponse> {
    const { task, history, difficulty } = req
    this.turn += 1

    // 会话开场：朗读任务 + 第一个问题（specs §3 F2 流程）
    if (history.length === 0) {
      return { text: task.opening, wasCorrect: null }
    }

    const last = history[history.length - 1]
    if (last.role !== 'student') {
      // 异常防御：重复上一问
      return { text: task.opening, wasCorrect: null }
    }

    const studentText = last.content
    const wasCorrect = assessStudent(studentText, task)
    const seed = this.turn + studentText.length

    // 直接求答案 → 苏格拉底式反问（绝不给答案）
    const askingForAnswer =
      /\b(what does .* mean|what is the answer|tell me the answer|what should i (write|say)|can you (tell|give) me|what happened|translate)\b/i.test(
        studentText
      )
    if (askingForAnswer) {
      const deflection = pick(DEFLECT, seed)
      return {
        text: wasCorrect === false ? deflection : `Hmm. ${deflection}`,
        wasCorrect: null, // 求答案不计入对错
      }
    }

    // 连续表示不知道（≥2 次触发情绪关照 + 提示，specs 规则 5）
    const lastTwo = history.slice(-3) // 学生最近两次发言（间隔 AI 消息）
    const stuckCount = lastTwo.filter(
      (t) => t.role === 'student' && /^(i don'?t know|idk|dunno|no idea)/i.test(t.content.trim())
    ).length
    if (stuckCount >= 1 && /^(i don'?t know|idk|dunno|no idea)/i.test(studentText.trim())) {
      const pool = FOLLOWUPS.simpler
      return {
        text: `This is tricky, isn't it? Let's try together. ${pick(pool, seed)}`,
        wasCorrect: null,
      }
    }

    // 常规追问：鼓励语 + 分层问题
    const praise = wasCorrect ? pick(PRAISE, seed) : 'Let us keep trying.'
    const pool = FOLLOWUPS[difficulty]
    const question = pick(pool, seed)
    return {
      text: `${praise} ${question}`,
      wasCorrect,
    }
  }
}

/* ============================================================
   SiliconFlow 适配器（真实 LLM）
   - 浏览器同源调 /api/llm，由 Vite dev server 代理转发到硅基流动
     （密钥仅存在服务端环境变量，不进前端代码包）
   - thinking 显式 disabled：短问答不需要推理链，提速明显
   - EVAL 协议：模型在回复末尾追加 EVAL: {"correct": ...}，前端剥离
   ============================================================ */

const SILICONFLOW_MODEL = 'zai-org/GLM-5.3-Flash'

/** EVAL 元数据行解析：从模型回复中提取质量评估，返回 [展示文本, 评估] */
function parseEval(raw: string): { text: string; wasCorrect: boolean | null } {
  const m = raw.match(/EVAL:\s*(\{[^}]*\})\s*$/i)
  if (!m) return { text: raw.trim(), wasCorrect: null }
  const text = raw.slice(0, m.index).trim()
  let wasCorrect: boolean | null = null
  try {
    const obj = JSON.parse(m[1]) as { correct?: boolean | null }
    wasCorrect = typeof obj.correct === 'boolean' ? obj.correct : null
  } catch {
    wasCorrect = null
  }
  return { text, wasCorrect }
}

export class SiliconFlowLLM implements SocraticLLM {
  async respond(req: LLMRequest): Promise<LLMResponse> {
    const { task, goalText, difficulty, history } = req

    // 组装消息：system + 任务/目标首条 + 历史（跳过首条开场）
    // 多语言理解：香港学生可能用粤语/中文/夹杂作答——AI 理解任何语言，但始终用简单英文提问
    const system =
      systemPromptFor(difficulty) +
      `\n\nMULTILINGUAL: The student may answer in Cantonese, Chinese, or a mix with English. Understand every language, but ALWAYS reply in simple English only.` +
      `\n\nOUTPUT FORMAT: plain text only. No markdown, no emoji, no bold, no lists. One short question per message. At the very end append exactly one line: EVAL: {"correct": true} or {"correct": false} or {"correct": null} — assessing the student's last answer. The student never sees this line.`
    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: system },
      {
        role: 'user',
        content: `Today's task "${task.title}" (${task.type}):\n${task.content}\n\nThe student's goal: ${goalText}`,
      },
    ]
    for (const turn of history) {
      if (turn === history[0]) continue // 开场白已含在任务上下文中
      messages.push({
        role: turn.role === 'ai' ? 'assistant' : 'user',
        content: turn.content,
      })
    }
    if (history.length === 0) {
      // 开场：由模型生成"朗读材料+第一问"
      messages.push({
        role: 'user',
        content: 'Start the session. Greet briefly, then ask your first question about the task.',
      })
    }

    let raw: string
    try {
      const res = await fetch('/api/llm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: SILICONFLOW_MODEL,
          temperature: 0.6,
          max_tokens: 300,
          thinking: { type: 'disabled' },
          messages,
        }),
      })
      if (!res.ok) throw new Error(`LLM HTTP ${res.status}`)
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>
      }
      raw = data.choices?.[0]?.message?.content ?? ''
      if (!raw) throw new Error('Empty completion')
    } catch (err) {
      // 网络失败降级：回退到 Mock 引擎，保证会话不中断
      console.warn('[LexiGuide] SiliconFlow call failed, falling back to mock:', err)
      return new MockSocraticLLM().respond(req)
    }

    const { text, wasCorrect } = parseEval(raw)
    if (!text) {
      return { text: 'Take your time. What do you think?', wasCorrect: null }
    }
    return { text, wasCorrect }
  }
}

/** 诊断：当前是否启用真实 LLM（VITE_USE_REAL_LLM=1 时启用） */
const useRealLLM = import.meta.env.VITE_USE_REAL_LLM === '1'

export function createLLM(): SocraticLLM {
  if (useRealLLM) return new SiliconFlowLLM()
  return new MockSocraticLLM()
}
