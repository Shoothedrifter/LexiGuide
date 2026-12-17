import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import type { Assessment, GuardRecord, MessageSource } from '../../shared/contracts.ts'
import { TASKS } from '../../shared/tasks.ts'
import { DEFAULT_JUDGE_MODEL, DEFAULT_MATERIAL_TUTOR_MODEL, DEFAULT_MODEL_ATTEMPT_TIMEOUT_MS, DEFAULT_TUTOR_MODEL } from '../config.ts'
import { ModelBudget } from '../model/budget.ts'
import { abortError, createModelClient, ModelError } from '../model/client.ts'
import type { ChatInput, ModelClient, ModelReply } from '../model/client.ts'
import { createModelPool } from '../model/pool.ts'
import type { ModelPoolAttempt } from '../model/pool.ts'
import { loadSkills } from '../skills/loader.ts'
import { detectReadingAnswerLeak } from './answer-guard.ts'
import { buildContext, tutorTurn } from './context.ts'
import type { TutorInput } from './context.ts'
import { chooseFallback, FALLBACKS } from './fallbacks.ts'
import { parseJudgement } from './judge.ts'
import { materialData, MATERIAL_SELECTION_PROMPT } from './material.ts'
import { buildMaterialQuestions } from './material-questions.ts'
import { repairMessages } from './repair.ts'
import { validateMessage } from './validate.ts'

export interface TutorResult { text: string; assessment: Assessment; source: MessageSource; guard: GuardRecord }
export type Tutor = ((input: TutorInput) => Promise<TutorResult>) & { metadata?: { skillCount: number; mode: 'model'|'template' } }
export interface TutorOptions {
  apiKey?: string; upstream?: string; tutorModel?: string; judgeModel?: string; materialTutorModel?: string
  tutorFallbackModels?: readonly string[]; judgeFallbackModels?: readonly string[]; materialTutorFallbackModels?: readonly string[]
  modelAttemptTimeoutMs?: number
  skillsDir?: string; promptsDir?: string; turnTimeoutMs?: number; fetch?: typeof globalThis.fetch
  now?: () => number; client?: ModelClient; budgetFactory?: () => ModelBudget
  allowMaterialModel?: boolean
}
const LOAD_SKILL = { type: 'function', function: { name: 'load_skill', description: 'Load an available read-only teaching skill by its indexed name.', parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'], additionalProperties: false } } }
export const MATERIAL_TUTOR_TIMEOUT_MS = 6500
type ModelStage = 'draft' | 'judge' | 'repair' | 'material'
const materialChoice = (text: string) => /^\s*\{\s*"question"\s*:\s*([1-9])\s*\}\s*$/.exec(text)?.[1]

/** 初始化时验证技能、提示词与模板，避免请求到来才发现部署缺文件。 */
export async function createTutor(options: TutorOptions = {}): Promise<Tutor> {
  const registry = await loadSkills(options.skillsDir ?? fileURLToPath(new URL('../../skills/', import.meta.url)))
  const promptsDir = options.promptsDir ?? fileURLToPath(new URL('../../prompts/', import.meta.url))
  const [judgePrompt, repairPrompt] = await Promise.all(['judge', 'repair'].map((name) => readFile(`${promptsDir}/${name}.md`, 'utf8')))
  if (!judgePrompt.trim() || !repairPrompt.trim()) throw new Error('判定/修复提示词为空')
  for (const levels of Object.values(FALLBACKS)) for (const pool of Object.values(levels)) for (const text of pool) if (!validateMessage(text).ok) throw new Error('模板未通过结构护栏')
  const client = options.client ?? createModelClient(options)
  const modelPool = createModelPool(client)
  const model = options.tutorModel ?? DEFAULT_TUTOR_MODEL
  const judgeModel = options.judgeModel ?? options.tutorModel ?? DEFAULT_JUDGE_MODEL
  const materialModel = options.materialTutorModel ?? DEFAULT_MATERIAL_TUTOR_MODEL
  const materialFallbacks = options.materialTutorFallbackModels ?? []
  const tutorFallbacks = options.tutorFallbackModels ?? []
  const fallbacks = { draft: tutorFallbacks, repair: tutorFallbacks, judge: options.judgeFallbackModels ?? [], material: materialFallbacks }
  const tutor: Tutor = async (input) => {
    if (input.signal?.aborted) throw abortError()
    const grounded = input.material ? { ...input, material: input.material } : undefined
    const task = grounded ? undefined : TASKS[input.state.goal.type].find((candidate) => candidate.id === input.state.taskId)
    if (!grounded && !task) throw new Error('导师收到未知任务')
    const requestBudgetMs = (options.turnTimeoutMs ?? 30000) - 2000
    const budget = options.budgetFactory?.() ?? new ModelBudget(grounded
      ? { timeoutMs: Math.min(requestBudgetMs, MATERIAL_TUTOR_TIMEOUT_MS), maxAttempts: new Set([materialModel, ...materialFallbacks]).size }
      : { timeoutMs: requestBudgetMs })
    const turn = tutorTurn(input)
    const previous = turn.previousQuestion
    let assessment: Assessment = 'unclear'
    let hasAssessment = false
    const reasons: string[] = []
    const loadedSkills: string[] = []
    const calls: Array<Omit<ModelPoolAttempt, 'errorCode'> & { stage: ModelStage; errorCode?: string }> = []
    const finish = (text: string, source: MessageSource): TutorResult => ({ text, assessment: input.mode === 'followup' ? assessment : 'unclear', source,
      guard: { at: new Date((options.now ?? Date.now)()).toISOString(), source, reasons: [...new Set(reasons)], assessment: input.mode === 'followup' ? assessment : 'unclear', attempts: budget.attempts, retries: budget.retries, calls, loadedSkills } })
    const invoke = async (stage: ModelStage, request: Omit<ChatInput, 'budget'|'signal'>, accept?: (reply: ModelReply) => boolean): Promise<ModelReply> => {
      const started = performance.now()
      const before = calls.length
      const candidates = fallbacks[stage]
      const usePool = candidates.length > 0 || options.modelAttemptTimeoutMs !== undefined
      try {
        if (input.signal?.aborted) throw abortError()
        if (!budget.canAttempt()) throw new Error('模型整轮预算已耗尽')
        const modelRequest = { ...request, budget, signal: input.signal }
        const needsJudge = stage === 'draft' || stage === 'repair'
        const reply = usePool ? await modelPool.chat({
          ...modelRequest, fallbackModels: candidates, attemptTimeoutMs: options.modelAttemptTimeoutMs ?? DEFAULT_MODEL_ATTEMPT_TIMEOUT_MS,
          reserveMs: needsJudge ? Math.min(3000, Math.floor(requestBudgetMs / 3)) : 0,
          reserveAttempts: needsJudge ? 1 : 0, accept,
          onAttempt(attempt) {
            calls.push({ ...attempt, stage })
            if (attempt.errorCode) reasons.push(`model-error:${attempt.errorCode}`)
            if (attempt.model !== request.model) reasons.push(`model-switch:${stage}`)
          },
        }) : await client.chat(modelRequest)
        if (input.signal?.aborted) throw abortError()
        if (budget.remaining() <= 0) throw new Error('模型整轮预算已耗尽')
        if (!usePool) calls.push({ stage, model: request.model, elapsedMs: reply.elapsedMs, usage: reply.usage })
        return reply
      } catch (error) {
        if (calls.length !== before) throw error
        // 失败同样需要计时，但只保存白名单错误码/HTTP状态，不复制message、body或cause。
        const errorCode = error instanceof ModelError && ['UPSTREAM','NETWORK','INVALID_RESPONSE','TIMEOUT'].includes(error.code) ? error.code
          : input.signal?.aborted || (error instanceof Error && error.name === 'AbortError') ? 'ABORTED'
          : !budget.canAttempt() ? 'BUDGET_EXHAUSTED' : 'UNKNOWN'
        const elapsedMs = error instanceof ModelError && Number.isFinite(error.elapsedMs) && error.elapsedMs! >= 0 ? error.elapsedMs! : Math.max(0, performance.now() - started)
        const status = error instanceof ModelError && Number.isInteger(error.status) && error.status! >= 100 && error.status! <= 599 ? error.status : undefined
        calls.push({ stage, model: request.model, elapsedMs, usage: {}, errorCode, ...(status === undefined ? {} : { status }) })
        reasons.push(`model-error:${errorCode}`)
        throw error
      }
    }
    if (grounded) {
      const questions = buildMaterialQuestions(grounded, previous)
      const fallback = () => finish(questions[0].text, 'fallback')
      if (!options.allowMaterialModel) { reasons.push('material-template-mode'); return fallback() }
      if (!options.apiKey && !options.client) { reasons.push('template-mode'); return fallback() }
      const selectedQuestion = (reply: ModelReply) => reply.toolCalls.length === 0
        && questions.find(candidate => candidate.id === materialChoice(reply.text))
      try {
        const reply = await invoke('material', {
          model: materialModel, temperature: 0, maxTokens: 24, enableThinking: false,
          messages: [
            { role: 'system', content: MATERIAL_SELECTION_PROMPT },
            { role: 'user', content: JSON.stringify({
              ...materialData(grounded), questions: questions.map(({ id, text }) => ({ id: Number(id), text })),
            }) },
          ],
        }, reply => Boolean(selectedQuestion(reply)))
        // Only a locally offered ID crosses the boundary into the student-visible reply.
        const question = selectedQuestion(reply)
        if (question) return finish(question.text, 'model')
        reasons.push('material-invalid-choice')
      } catch (error) {
        if (input.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw abortError()
      }
      return fallback()
    }
    const fallback = (): TutorResult => finish(chooseFallback(task!.type, input.state.difficulty, previous, input.state.turns.length), 'fallback')
    const check = async (candidate: string): Promise<boolean> => {
      const structural = validateMessage(candidate, previous)
      if (!structural.ok) { reasons.push(...structural.reasons); return false }
      const leak = detectReadingAnswerLeak(input, task!, candidate)
      if (leak) { reasons.push(leak); return false }
      const data = { task, goal: input.state.goal, mode: input.mode, ...turn, candidate }
      const validJudgement = (reply: ModelReply) => reply.toolCalls.length ? null : parseJudgement(reply.text)
      const response = await invoke('judge', { model: judgeModel, temperature: 0, maxTokens: 60, enableThinking: false, messages: [
        { role: 'system', content: judgePrompt },
        { role: 'user', content: JSON.stringify(data) },
      ] }, reply => Boolean(validJudgement(reply)))
      const judgement = validJudgement(response)
      if (!judgement) { reasons.push('judge-invalid'); return false }
      if (!hasAssessment) { assessment = judgement.student_answer; hasAssessment = true }
      if (judgement.leaks_answer) { reasons.push('leaks-answer'); return false }
      return true
    }
    if (!options.apiKey && !options.client) { reasons.push('template-mode'); return fallback() }
    try {
      const messages = buildContext(input, task!, registry)
      const tools = registry.forPhase('chat', input.state.difficulty, 'on-demand').length ? [LOAD_SKILL] : []
      let draft = ''
      for (let step = 0; step < 3; step++) {
        const response = await invoke('draft', { model, messages: [...messages], tools, temperature: 0.25, maxTokens: 96, enableThinking: false })
        if (!response.toolCalls.length) { draft = response.text; break }
        if (response.toolCalls.length > 8) throw new Error('工具调用数量超限')
        messages.push({ role: 'assistant', content: response.text || null, tool_calls: response.toolCalls })
        for (const call of response.toolCalls) {
          let result: string
          try {
            if (call.function.name !== 'load_skill') throw new Error('不允许的工具')
            if (call.function.arguments.length > 1000) throw new Error('技能参数过长')
            const args = JSON.parse(call.function.arguments)
            if (!args || typeof args.name !== 'string' || Object.keys(args).length !== 1) throw new Error('技能参数无效')
            result = registry.load(args.name, 'chat', input.state.difficulty)
            loadedSkills.push(args.name)
          } catch { result = '不允许的工具或技能；请仅使用已提供的索引继续提问。' }
          messages.push({ role: 'tool', tool_call_id: call.id, content: result })
        }
      }
      if (!draft) { reasons.push('tool-loop-limit'); return fallback() }
      if (await check(draft)) return finish(draft, 'model')
      const mayRepeatAnswer = reasons.some(reason => reason === 'reading-answer-disclosed' || reason === 'reading-answer-overhint')
      const repaired = await invoke('repair', { model, messages: repairMessages(repairPrompt, input, task!, mayRepeatAnswer ? undefined : draft, reasons),
        temperature: 0.15, maxTokens: 96, enableThinking: false })
      if (!repaired.toolCalls.length && await check(repaired.text)) return finish(repaired.text, 'repaired')
      reasons.push('repair-failed')
    } catch (error) {
      if (input.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw abortError()
      // 只保留可审计的错误分类，不把上游原文、学生内容或密钥写到日志。
      reasons.push(error instanceof Error && error.message.includes('预算') ? 'budget-exhausted' : 'model-unavailable')
    }
    return fallback()
  }
  tutor.metadata = { skillCount: registry.skills.length, mode: options.apiKey || options.client ? 'model' : 'template' }
  return tutor
}
