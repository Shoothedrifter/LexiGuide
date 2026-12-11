import { mkdir, readFile, writeFile, rename, readdir, rm, access } from 'node:fs/promises'
import { constants } from 'node:fs'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { ApiError } from '../../shared/contracts.ts'
import type { SessionState } from '../../shared/contracts.ts'
import type { SessionStore } from './types.ts'

export interface FileStoreOptions {
  retentionDays?: number
  now?: () => number
  io?: { rename?: (from: string, to: string) => Promise<void>; writeFile?: (path: string, data: string) => Promise<unknown> }
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const isTime = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value))
const object = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value)

/** 损坏文件不能被当成“不存在”，否则重启会重复创建已经提交的会话。 */
function validate(value: unknown): asserts value is SessionState {
  if (!object(value) || value.schemaVersion !== 1 || !UUID.test(value.sessionId) || !UUID.test(value.creationRequestId)
    || !Number.isInteger(value.version) || value.version < 1 || typeof value.creationPayloadHash !== 'string'
    || !(value.studentRef === null || typeof value.studentRef === 'string')
    || !['chat','reflection','done'].includes(value.phase)
    || !object(value.goal) || !['reading','writing','vocabulary','speaking'].includes(value.goal.type) || typeof value.goal.text !== 'string'
    || typeof value.taskId !== 'string' || !Number.isInteger(value.confidenceBefore) || value.confidenceBefore < 1 || value.confidenceBefore > 5
    || !(value.confidenceAfter === null || (Number.isInteger(value.confidenceAfter) && value.confidenceAfter >= 1 && value.confidenceAfter <= 5))
    || !['standard','harder','simpler'].includes(value.difficulty) || !Number.isInteger(value.streak)
    || !Number.isInteger(value.maxTurns) || value.maxTurns < 1 || !Number.isFinite(value.timeCapMinutes) || value.timeCapMinutes <= 0
    || !isTime(value.lastUpdatedAt) || !(value.chatStartedAt === null || isTime(value.chatStartedAt)) || !(value.chatEndedAt === null || isTime(value.chatEndedAt))
    || !Array.isArray(value.turns) || !Array.isArray(value.guardLog) || !Array.isArray(value.reflections) || !Array.isArray(value.receipts)) {
    throw new Error('会话文件格式无效或 schemaVersion 不受支持')
  }
  if (value.turns.some((turn: unknown) => !object(turn) || typeof turn.id !== 'string' || !['ai','student'].includes(turn.role) || typeof turn.content !== 'string' || !isTime(turn.at))
    || value.reflections.length > 3 || value.reflections.some((item: unknown, index: number) => !object(item) || item.questionIndex !== index || typeof item.question !== 'string' || typeof item.answer !== 'string')
    || value.receipts.some((item: unknown) => !object(item) || !UUID.test(item.requestId) || typeof item.operation !== 'string' || typeof item.payloadHash !== 'string' || !Number.isInteger(item.committedVersion) || item.committedVersion < 1 || item.committedVersion > value.version || !isTime(item.at))
    || new Set(value.receipts.map((item: {requestId:string}) => item.requestId)).size !== value.receipts.length
    || !(value.record === null || (object(value.record) && value.phase === 'done'
      && value.record.sessionId === value.sessionId && value.record.studentId === (value.studentRef ?? value.sessionId)
      && value.record.completed === true && Number.isInteger(value.record.duration) && value.record.duration >= 1
      && value.record.goalType === value.goal.type && value.record.goalText === value.goal.text
      && value.record.confidenceBefore === value.confidenceBefore && value.record.confidenceAfter === value.confidenceAfter
      && value.record.difficulty === value.difficulty && isTime(value.record.date)))
    || (value.phase === 'done' && (!value.record || value.reflections.length !== 3))) {
    throw new Error('会话文件中的轮次、反思、回执或完成记录无效')
  }
}

export class FileSessionStore implements SessionStore {
  readonly directory: string
  private creationIndex = new Map<string, string>()
  private locks = new Set<string>()
  private ready = false
  private retentionDays: number
  private now: () => number
  private io: Required<NonNullable<FileStoreOptions['io']>>

  constructor(dataDir: string, options: FileStoreOptions = {}) {
    this.directory = join(resolve(dataDir), 'sessions')
    this.retentionDays = options.retentionDays ?? 30
    this.now = options.now ?? Date.now
    this.io = { rename: options.io?.rename ?? rename, writeFile: options.io?.writeFile ?? ((path, data) => writeFile(path, data, { flag: 'wx', mode: 0o600 })) }
  }
  private path(id: string): string {
    if (!UUID.test(id)) throw new ApiError(400, 'BAD_REQUEST', '会话标识必须是 UUID')
    return join(this.directory, `${id}.json`)
  }
  private checkReady() { if (!this.ready) throw new Error('会话存储尚未初始化') }

  async initialize(): Promise<void> {
    this.ready = false
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    await access(this.directory, constants.R_OK | constants.W_OK)
    const index = new Map<string, string>()
    for (const name of await readdir(this.directory)) {
      if (!name.endsWith('.json')) continue
      const id = name.slice(0, -5)
      const state: unknown = JSON.parse(await readFile(this.path(id), 'utf8'))
      validate(state)
      if (state.sessionId !== id || index.has(state.creationRequestId)) throw new Error(`会话索引冲突：${name}`)
      index.set(state.creationRequestId, id)
    }
    this.creationIndex = index
    this.ready = true
  }
  async get(id: string): Promise<SessionState | null> {
    this.checkReady()
    const path = this.path(id)
    try {
      const state: unknown = JSON.parse(await readFile(path, 'utf8'))
      validate(state)
      if (state.sessionId !== id) throw new Error('会话文件名与内容标识不一致')
      return state
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }
  async save(state: SessionState): Promise<void> {
    this.checkReady()
    validate(state)
    const target = this.path(state.sessionId)
    const existingId = this.creationIndex.get(state.creationRequestId)
    if (existingId && existingId !== state.sessionId) throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', '创建请求已存在')
    const previous = await this.get(state.sessionId)
    if (previous && previous.creationRequestId !== state.creationRequestId) throw new Error('不允许修改会话创建标识')
    const temporary = join(this.directory, `.${state.sessionId}.${randomUUID()}.tmp`)
    try {
      await this.io.writeFile(temporary, JSON.stringify(state))
      await this.io.rename(temporary, target)
      this.creationIndex.set(state.creationRequestId, state.sessionId)
    } finally {
      await rm(temporary, { force: true })
    }
  }
  async findByCreationRequestId(id: string): Promise<SessionState | null> {
    this.checkReady()
    const sessionId = this.creationIndex.get(id)
    return sessionId ? this.get(sessionId) : null
  }
  async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    if (this.locks.has(key)) throw new ApiError(409, 'SESSION_BUSY', '会话正在处理中，请稍后重试')
    this.locks.add(key)
    try { return await fn() } finally { this.locks.delete(key) }
  }
  async delete(id: string): Promise<void> {
    this.path(id)
    await this.withLock(id, async () => this.remove(id))
  }
  private async remove(id: string): Promise<void> {
    const state = await this.get(id)
    await rm(this.path(id), { force: true })
    if (state) this.creationIndex.delete(state.creationRequestId)
    else for (const [key, sessionId] of this.creationIndex) if (sessionId === id) this.creationIndex.delete(key)
  }
  async cleanup(): Promise<number> {
    this.checkReady()
    if (!this.retentionDays) return 0
    let count = 0
    const cutoff = this.now() - this.retentionDays * 86400000
    for (const id of [...new Set(this.creationIndex.values())]) {
      if (this.locks.has(id)) continue
      await this.withLock(id, async () => {
        const state = await this.get(id)
        if (state && Date.parse(state.lastUpdatedAt) < cutoff) { await this.remove(id); count++ }
      })
    }
    return count
  }
}
