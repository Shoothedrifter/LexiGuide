import { ApiError } from '../../shared/contracts.ts'
import type { CreateSessionInput, SessionState, Assessment, MessageSource, GuardRecord, MaterialCitation } from '../../shared/contracts.ts'
import { REFLECTION_QUESTIONS } from '../../shared/reflection.ts'
import { adjustDifficulty, simplifyDifficulty } from './difficulty.ts'
import { MATERIAL_TASK_ID } from './material.ts'

export interface CreateStateOptions { sessionId: string; now: string; timeCapMinutes?: number; maxTurns?: number; creationPayloadHash?: string; materialOwnerId?: string }
export type SessionEvent =
  | { type: 'opening'; text: string; source: MessageSource; guard?: GuardRecord; citations?: MaterialCitation[] }
  | { type: 'turn'; studentText: string; text: string; assessment: Assessment; source: MessageSource; guard?: GuardRecord; citations?: MaterialCitation[] }
  | { type: 'simplify' }
  | { type: 'end' }
  | { type: 'reflection'; questionIndex: number; answer: string }
  | { type: 'finish'; confidenceAfter: number }

/** 创建业务状态；版本与回执由 service 在提交点统一推进。 */
export function createState(input: CreateSessionInput, options: CreateStateOptions): SessionState {
  if (input.source && !options.materialOwnerId) throw new Error('缺少材料会话所有者')
  return {
    schemaVersion: input.source ? 2 : 1, sessionId: options.sessionId, version: 1,
    creationRequestId: input.requestId, creationPayloadHash: options.creationPayloadHash ?? '',
    studentRef: input.studentRef, phase: 'chat', goal: { type: input.goalType, text: input.goalText },
    taskId: input.source ? MATERIAL_TASK_ID : input.taskId,
    ...(input.source ? { learningSource: structuredClone(input.source), materialOwnerId: options.materialOwnerId } : {}),
    confidenceBefore: input.confidenceBefore, confidenceAfter: null, difficulty: 'standard', streak: 0,
    turns: [], guardLog: [], reflections: [], receipts: [], record: null,
    chatStartedAt: options.now, chatEndedAt: null, timeCapMinutes: options.timeCapMinutes ?? 20,
    maxTurns: options.maxTurns ?? 60, lastUpdatedAt: options.now,
  }
}

export function applyEvent(state: SessionState, event: SessionEvent, now: string): SessionState {
  const s = structuredClone(state)
  const phase = (expected: SessionState['phase']) => {
    if (s.phase !== expected) throw new ApiError(409, 'INVALID_PHASE', '当前阶段不能执行此操作', s.version)
  }
  const end = () => { s.phase = 'reflection'; s.chatEndedAt = now }
  switch (event.type) {
    case 'opening':
      phase('chat')
      if (s.turns.length) throw new ApiError(409, 'INVALID_PHASE', '会话已经开始', s.version)
      s.turns.push({ id: `${s.sessionId}:opening`, role: 'ai', content: event.text, at: now, source: event.source,
        ...(event.citations ? { citations: structuredClone(event.citations) } : {}) })
      if (event.guard) s.guardLog.push(structuredClone(event.guard))
      break
    case 'simplify':
      phase('chat')
      s.difficulty = simplifyDifficulty(s.difficulty)
      s.streak = 0
      break
    case 'turn': {
      phase('chat')
      const count = s.turns.filter(turn => turn.role === 'student').length
      if (count >= s.maxTurns) throw new ApiError(409, 'INVALID_PHASE', '已达到会话轮次上限', s.version)
      s.turns.push(
        { id: `${s.sessionId}:student:${count}`, role: 'student', content: event.studentText, at: now },
        { id: `${s.sessionId}:ai:${count}`, role: 'ai', content: event.text, at: now, source: event.source, assessment: event.assessment,
          ...(event.citations ? { citations: structuredClone(event.citations) } : {}) },
      )
      Object.assign(s, adjustDifficulty(s.difficulty, s.streak, event.assessment))
      if (event.guard) s.guardLog.push(structuredClone(event.guard))
      if (count + 1 >= s.maxTurns) end()
      break
    }
    case 'end': phase('chat'); end(); break
    case 'reflection':
      phase('reflection')
      if (event.questionIndex !== s.reflections.length || event.questionIndex >= REFLECTION_QUESTIONS.length) throw new ApiError(409, 'REFLECTION_INDEX_CONFLICT', '反思题号已变化，请刷新后重试', s.version)
      s.reflections.push({ questionIndex: event.questionIndex, question: REFLECTION_QUESTIONS[event.questionIndex], answer: event.answer.trim() })
      break
    case 'finish': {
      phase('reflection')
      if (s.reflections.length !== REFLECTION_QUESTIONS.length) throw new ApiError(409, 'INVALID_PHASE', '请先完成三道反思题', s.version)
      if (!Number.isInteger(event.confidenceAfter) || event.confidenceAfter < 1 || event.confidenceAfter > 5) throw new ApiError(400, 'BAD_REQUEST', '信心必须为 1–5')
      s.confidenceAfter = event.confidenceAfter
      s.phase = 'done'
      const duration = s.chatStartedAt && s.chatEndedAt ? Math.max(1, Math.round((Date.parse(s.chatEndedAt) - Date.parse(s.chatStartedAt)) / 60000)) : 20
      s.record = { sessionId: s.sessionId, studentId: s.studentRef ?? s.sessionId, date: s.chatStartedAt ?? now, goalType: s.goal.type, goalText: s.goal.text, duration, confidenceBefore: s.confidenceBefore, confidenceAfter: event.confidenceAfter, difficulty: s.difficulty, completed: true }
      break
    }
  }
  return s
}
