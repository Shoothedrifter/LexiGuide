/** 所有成功写入只有一个提交点；HTTP 断开不能撤销已经开始的原子提交。 */
import { randomUUID, createHash } from 'node:crypto'
import { ApiError } from '../../shared/contracts.ts'
import type { CreateSessionInput, SessionState, SessionOperation, SessionResponse, Assessment, MessageSource, GuardRecord } from '../../shared/contracts.ts'
import { createState, applyEvent } from './state.ts'
import { toSnapshot } from './snapshot.ts'

export interface SessionStore {
  get(id: string): Promise<SessionState | null>
  findByCreationRequestId(id: string): Promise<SessionState | null>
  save(state: SessionState): Promise<void>
  delete(id: string): Promise<void>
  withLock<T>(key: string, fn: () => Promise<T>): Promise<T>
}
export interface TutorInput { mode: 'opening' | 'followup' | 'hint'; state: SessionState; studentText?: string; signal?: AbortSignal }
export interface TutorOutput { text: string; assessment: Assessment; source: MessageSource; guard: GuardRecord }
export type Tutor = (input: TutorInput) => Promise<TutorOutput>
interface Options { store: SessionStore; tutor: Tutor; now?: () => number; sessionCapMinutes?: number; maxTurns?: number; log?: (record: Record<string, unknown>) => void }
/** 只对已校验 JSON 载荷摘要，稳定字段顺序避免重放误判。 */
function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`).join(',')}}`
  return JSON.stringify(value) ?? 'null'
}
function digest(operation: string, id: string, input: object): string {
  const { requestId: _, ...payload } = input as Record<string, unknown>
  return createHash('sha256').update(stable({ operation, id, payload })).digest('hex')
}
export class SessionService {
  private options: Options
  constructor(options: Options) { this.options = options }
  private timestamp() { return new Date((this.options.now ?? Date.now)()).toISOString() }
  private log(value: Record<string, unknown>) { try { this.options.log?.(value) } catch { /* 观测失败不能影响已提交操作 */ } }
  private response(state: SessionState, requestId?: string): SessionResponse {
    const receipt = state.receipts.find(r => r.requestId === requestId)
    return {
      session: toSnapshot(state, this.timestamp()),
      ...(state.record ? { record: state.record } : {}),
      ...(requestId ? { requestStatus: receipt ? { requestId, committedVersion: receipt.committedVersion } : null } : {}),
    }
  }
  async get(id: string, requestId?: string): Promise<SessionResponse> {
    const state = await this.options.store.get(id)
    if (!state) throw new ApiError(404, 'NOT_FOUND', '会话不存在或已过期')
    return this.response(state, requestId)
  }
  async create(input: CreateSessionInput, signal?: AbortSignal): Promise<SessionResponse> {
    const started = performance.now()
    return this.options.store.withLock(`create:${input.requestId}`, async () => {
      const hash = digest('create', '', input)
      const prior = await this.options.store.findByCreationRequestId(input.requestId)
      if (prior) {
        if (prior.creationPayloadHash !== hash) throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', '请求标识已用于其他参数')
        this.log({ event: 'replay', requestId: input.requestId, sessionId: prior.sessionId, version: prior.version })
        return this.response(prior, input.requestId)
      }
      signal?.throwIfAborted()
      let state = createState(input, { sessionId: randomUUID(), now: this.timestamp(), timeCapMinutes: this.options.sessionCapMinutes, maxTurns: this.options.maxTurns, creationPayloadHash: hash })
      const reply = await this.options.tutor({ mode: 'opening', state, signal })
      signal?.throwIfAborted()
      state = applyEvent(state, { type: 'opening', text: reply.text, source: reply.source, guard: reply.guard }, this.timestamp())
      return this.commit(state, 'create', input.requestId, hash, started)
    })
  }
  async execute(id: string, op: SessionOperation, signal?: AbortSignal): Promise<SessionResponse> {
    const started = performance.now()
    return this.options.store.withLock(id, async () => {
      const state = await this.options.store.get(id)
      if (!state) throw new ApiError(404, 'NOT_FOUND', '会话不存在或已过期')
      const hash = digest(op.operation, id, op.input)
      const receipt = state.receipts.find(r => r.requestId === op.input.requestId)
      if (receipt) {
        if (receipt.operation !== op.operation || receipt.payloadHash !== hash) throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', '请求标识已用于其他参数')
        this.log({ event: 'replay', requestId: op.input.requestId, sessionId: id, version: state.version })
        return this.response(state, op.input.requestId)
      }
      if (state.phase === 'done') throw new ApiError(409, 'INVALID_PHASE', '会话已经完成')
      if (state.version !== op.input.expectedVersion) throw new ApiError(409, 'VERSION_CONFLICT', '会话已更新，请重新读取', state.version)
      signal?.throwIfAborted()
      let next: SessionState
      const now = this.timestamp()
      if (op.operation === 'turns') {
        if (state.phase !== 'chat') throw new ApiError(409, 'INVALID_PHASE', '当前阶段不能发言')
        const hint = op.input.action === 'dont-understand'
        const working = hint ? applyEvent(state, { type: 'simplify' }, now) : state
        const studentText = hint ? "I don't understand." : op.input.text!
        const context = { ...working, turns: [...working.turns, { id: randomUUID(), role: 'student' as const, content: studentText, at: now }] }
        const reply = await this.options.tutor({ mode: hint ? 'hint' : 'followup', state: context, studentText, signal })
        signal?.throwIfAborted()
        next = applyEvent(working, { type: 'turn', studentText, text: reply.text, assessment: hint ? 'unclear' : reply.assessment, source: reply.source, guard: reply.guard }, this.timestamp())
      } else if (op.operation === 'reflection') {
        next = applyEvent(state, { type: 'reflection', questionIndex: op.input.questionIndex, answer: op.input.answer }, now)
      } else if (op.operation === 'finish') {
        next = applyEvent(state, { type: 'finish', confidenceAfter: op.input.confidenceAfter }, now)
      } else next = applyEvent(state, { type: 'end' }, now)
      signal?.throwIfAborted()
      next.version = state.version + 1
      return this.commit(next, op.operation, op.input.requestId, hash, started)
    })
  }
  private async commit(state: SessionState, operation: string, requestId: string, payloadHash: string, started: number) {
    const at = this.timestamp()
    const next = { ...state, lastUpdatedAt: at, receipts: [...state.receipts, { requestId, operation, payloadHash, committedVersion: state.version, at }] }
    await this.options.store.save(next)
    const guard = ['create', 'turns'].includes(operation) ? next.guardLog.at(-1) : undefined
    this.log({ event: 'committed', at, sessionId: next.sessionId, requestId, version: next.version, operation, elapsedMs: performance.now() - started,
      ...(guard ? { guard: { source: guard.source, reasons: guard.reasons, attempts: guard.attempts, retries: guard.retries, calls: guard.calls, loadedSkills: guard.loadedSkills } } : {}) })
    return this.response(next, requestId)
  }
  async delete(id: string) { await this.options.store.delete(id) }
}
