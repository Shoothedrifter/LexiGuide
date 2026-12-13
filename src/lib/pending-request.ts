import type { SessionResponse } from '../../shared/contracts.ts'
import { ApiError } from '../../shared/contracts.ts'
import type { SessionApi } from './api.ts'
export interface StoragePort { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }
export interface PendingOperation { requestId: string; studentRef: string; sessionId?: string; path: string; body: Record<string, unknown> }
export const PENDING_KEY = 'lexiguide.pendingOperation'
export const ACTIVE_KEY = 'lexiguide.activeSession'
export const MATERIAL_PENDING_KEY = 'lexiguide.pendingMaterialOperation'
const MATERIAL_OPERATIONS = ['create', 'turns', 'end', 'reflection', 'finish'] as const
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
export interface MaterialPendingOperation {
  kind: 'material'
  requestId: string
  studentRef: string | null
  operation: typeof MATERIAL_OPERATIONS[number]
  sessionId?: string
  body?: Record<string, unknown>
}
export function loadPending(storage: StoragePort): PendingOperation | null {
  const raw = storage.getItem(PENDING_KEY)
  if (!raw) return null
  const item = JSON.parse(raw) as PendingOperation
  if (!item || typeof item.requestId !== 'string' || typeof item.studentRef !== 'string' || typeof item.path !== 'string' || !item.body || item.body.requestId !== item.requestId) throw new Error('Invalid pending request')
  const expectedPath = item.sessionId ? `/api/sessions/${encodeURIComponent(item.sessionId)}/` : '/api/sessions'
  if (item.sessionId ? !['turns', 'end', 'reflection', 'finish'].some((action) => item.path === expectedPath + action) : item.path !== expectedPath) throw new Error('Invalid pending request path')
  return item
}
export function savePending(storage: StoragePort, pending: PendingOperation): void { storage.setItem(PENDING_KEY, JSON.stringify(pending)) }
export function clearPending(storage: StoragePort): void { storage.removeItem(PENDING_KEY) }
export function loadActive(storage: StoragePort): string | null { return storage.getItem(ACTIVE_KEY) }
export function saveActive(storage: StoragePort, id: string): void { storage.setItem(ACTIVE_KEY, id) }
export function clearActive(storage: StoragePort): void { storage.removeItem(ACTIVE_KEY) }
/** 未知提交结果只能用原键确认或重放，不能自动换版本后重复表达旧意图。 */
export async function recoverPending(pending: PendingOperation, api: SessionApi): Promise<SessionResponse> {
  if (pending.sessionId) {
    const latest = await api(`/api/sessions/${encodeURIComponent(pending.sessionId)}?requestId=${encodeURIComponent(pending.requestId)}`)
    if (latest.requestStatus?.requestId === pending.requestId) return latest
  }
  return api(pending.path, { method: 'POST', body: pending.body })
}

export function loadMaterialPending(storage: StoragePort): MaterialPendingOperation | null {
  const raw = storage.getItem(MATERIAL_PENDING_KEY)
  if (!raw) return null
  const item = JSON.parse(raw) as MaterialPendingOperation | null
  if (!item || item.kind !== 'material' || typeof item.requestId !== 'string' || !uuid.test(item.requestId)
    || !(item.studentRef === null || typeof item.studentRef === 'string') || !MATERIAL_OPERATIONS.includes(item.operation)
    || (item.operation === 'create' ? item.sessionId !== undefined : typeof item.sessionId !== 'string' || !uuid.test(item.sessionId))) {
    throw new Error('Invalid pending material request')
  }
  const { kind, requestId, studentRef, operation, sessionId } = item
  return { kind, requestId, studentRef, operation, sessionId }
}

export function saveMaterialPending(storage: StoragePort, pending: MaterialPendingOperation): void {
  // Request bodies contain student text and remain in memory even when a response is lost.
  const { kind, requestId, studentRef, operation, sessionId } = pending
  storage.setItem(MATERIAL_PENDING_KEY, JSON.stringify({ kind, requestId, studentRef, operation, sessionId }))
}

export function clearMaterialPending(storage: StoragePort): void { storage.removeItem(MATERIAL_PENDING_KEY) }

export async function recoverMaterialPending(pending: MaterialPendingOperation, api: SessionApi) {
  const resource = pending.sessionId ? `/api/sessions/${encodeURIComponent(pending.sessionId)}` : '/api/sessions'
  const receiptPath = `${resource}?requestId=${encodeURIComponent(pending.requestId)}`
  let response: SessionResponse | null = null
  try {
    response = await api(receiptPath)
    if (!response.session.learningSource || response.session.studentRef !== pending.studentRef
      || (pending.sessionId && response.session.sessionId !== pending.sessionId)) throw new Error('Invalid material receipt')
    if (response.requestStatus?.requestId === pending.requestId) return { response, committed: true }
  } catch (error) {
    if (pending.sessionId || !(error instanceof ApiError) || error.status !== 404) throw error
  }
  if (!pending.body) return { response, committed: false }
  const path = pending.sessionId ? `${resource}/${pending.operation}` : resource
  return { response: await api(path, { method: 'POST', body: pending.body }), committed: true }
}
