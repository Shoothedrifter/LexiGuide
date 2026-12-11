import type { SessionResponse } from '../../shared/contracts.ts'
import type { SessionApi } from './api.ts'
export interface StoragePort { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }
export interface PendingOperation { requestId: string; studentRef: string; sessionId?: string; path: string; body: Record<string, unknown> }
export const PENDING_KEY = 'lexiguide.pendingOperation'
export const ACTIVE_KEY = 'lexiguide.activeSession'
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
