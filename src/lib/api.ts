import { ApiError } from '../../shared/contracts.ts'
import type { ErrorCode, MaterialSessionSource, SessionResponse } from '../../shared/contracts.ts'
import { clientHeaders } from '../../shared/client-headers.ts'
export interface ApiOptions {
  fetch?: typeof fetch
  timeoutMs?: number
  schedule?: (callback: () => void, ms: number) => () => void
}
export type SessionApi = (path: string, options?: { method?: 'GET' | 'POST'; body?: unknown }) => Promise<SessionResponse>
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const confidence = (value: unknown) => Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 5
const positiveInt = (value: unknown) => Number.isInteger(value) && Number(value) > 0
const date = (value: unknown) => typeof value === 'string' && Number.isFinite(Date.parse(value))
const segmentId = (value: unknown) => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value)
const materialId = (value: unknown) => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)

function isMaterialSource(value: unknown): value is MaterialSessionSource {
  return object(value) && value.kind === 'material' && materialId(value.materialId)
    && Number.isSafeInteger(value.revision) && positiveInt(value.revision) && positiveInt(value.pageNumber) && Number(value.pageNumber) <= 10
    && Array.isArray(value.segmentIds) && value.segmentIds.length > 0 && value.segmentIds.length <= 3
    && value.segmentIds.every(segmentId) && new Set(value.segmentIds).size === value.segmentIds.length
    && (value.instructionSegmentId === undefined || (segmentId(value.instructionSegmentId) && !value.segmentIds.includes(value.instructionSegmentId)))
}

function citationsMatch(value: unknown, source: MaterialSessionSource | undefined): boolean {
  if (value === undefined) return true
  return Boolean(source && Array.isArray(value) && value.every((citation) =>
    object(citation) && citation.materialId === source.materialId && citation.revision === source.revision
    && citation.pageNumber === source.pageNumber && positiveInt(citation.order) && typeof citation.segmentId === 'string'
    && (source.segmentIds.includes(citation.segmentId) || source.instructionSegmentId === citation.segmentId)))
}

/** 检查来自网络的契约，避免错误 body 被当成可展示的会话。 */
function isSessionResponse(value: unknown): value is SessionResponse {
  if (!object(value) || !object(value.session)) return false
  const s = value.session
  if (typeof s.sessionId !== 'string' || !(s.studentRef === null || typeof s.studentRef === 'string') || !positiveInt(s.version)) return false
  if (!['chat', 'reflection', 'done'].includes(String(s.phase)) || !['standard', 'harder', 'simpler'].includes(String(s.difficulty))) return false
  if (!object(s.goal) || !['reading', 'writing', 'vocabulary', 'speaking'].includes(String(s.goal.type)) || typeof s.goal.text !== 'string' || typeof s.taskId !== 'string') return false
  const source = s.learningSource
  if (source !== undefined && (!isMaterialSource(source) || s.goal.type !== 'reading')) return false
  if (!confidence(s.confidenceBefore) || !(s.confidenceAfter === null || confidence(s.confidenceAfter))) return false
  if (!Array.isArray(s.turns) || !s.turns.every((t) => object(t) && typeof t.id === 'string' && ['ai', 'student'].includes(String(t.role)) && typeof t.content === 'string' && date(t.at) && citationsMatch(t.citations, source))) return false
  if (!Array.isArray(s.reflections) || s.reflections.length > 3 || !s.reflections.every((r, index) => object(r) && r.questionIndex === index && typeof r.question === 'string' && typeof r.answer === 'string')) return false
  if (!(s.timeCapAt === null || date(s.timeCapAt)) || typeof s.timeCapReached !== 'boolean' || !(s.source === null || ['model', 'repaired', 'fallback'].includes(String(s.source)))) return false
  if (value.requestStatus !== undefined && value.requestStatus !== null && !(object(value.requestStatus) && typeof value.requestStatus.requestId === 'string' && positiveInt(value.requestStatus.committedVersion) && Number(value.requestStatus.committedVersion) <= Number(s.version))) return false
  const r = value.record
  if (s.phase === 'done' && !object(r)) return false
  if (r !== undefined && (!object(r) || r.sessionId !== s.sessionId || r.studentId !== (s.studentRef ?? s.sessionId) || typeof r.date !== 'string' || r.goalType !== s.goal.type || typeof r.goalText !== 'string' || !positiveInt(r.duration) || !confidence(r.confidenceBefore) || !confidence(r.confidenceAfter) || r.difficulty !== s.difficulty || r.completed !== true)) return false
  return true
}

export function createApi(options: ApiOptions = {}): SessionApi {
  const send = options.fetch ?? globalThis.fetch.bind(globalThis)
  const schedule = options.schedule ?? ((callback, ms) => { const timer = setTimeout(callback, ms); return () => clearTimeout(timer) })
  return async (path, init = {}) => {
    const controller = new AbortController()
    let cancelTimer = () => {}
    const timeout = new Promise<never>((_resolve, reject) => {
      cancelTimer = schedule(() => {
        const error = new Error('Request timed out. Please try again.')
        controller.abort(error)
        reject(error)
      }, options.timeoutMs ?? 45000)
    })
    try {
      // 超时覆盖 body 读取；迟到结果只会被丢弃，不会触发状态写入。
      return await Promise.race([timeout, (async () => {
        const res = await send(path, { method: init.method ?? 'GET', headers: clientHeaders(init.body !== undefined), ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }), signal: controller.signal })
        const body: unknown = await res.json().catch(() => null)
        if (!res.ok) {
          const detail = object(body) && object(body.error) ? body.error : null
          throw new ApiError(res.status, (detail?.code ?? 'INTERNAL_ERROR') as ErrorCode, typeof detail?.message === 'string' ? detail.message : 'Something went wrong. Please try again.', object(body) && typeof body.currentVersion === 'number' ? body.currentVersion : undefined)
        }
        if (!isSessionResponse(body)) throw new Error('Invalid session response. Please try again.')
        if (init.method === 'POST' && (!body.requestStatus || !object(init.body) || body.requestStatus.requestId !== init.body.requestId || body.requestStatus.committedVersion > body.session.version)) throw new Error('Invalid session response acknowledgement. Please try again.')
        return body
      })()])
    } finally {
      cancelTimer()
    }
  }
}
