import { createHash } from 'node:crypto'
import { ApiError } from '../../shared/contracts.ts'
import type { SessionState, RequestReceipt } from '../../shared/contracts.ts'

/** 稳定 JSON 只接受可确定序列化的数据；undefined 不能悄悄丢字段。 */
function canonical(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return JSON.stringify(value)
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const object = value as Record<string, unknown>
    return `{${Object.keys(object).sort().map(key => `${JSON.stringify(key)}:${canonical(object[key])}`).join(',')}}`
  }
  throw new Error('载荷必须是有效 JSON 数据')
}
export function payloadHash(value: unknown): string {
  return createHash('sha256').update(canonical(value)).digest('hex')
}
export function findReceipt(state: SessionState, requestId: string, operation: string, hash: string): RequestReceipt | null {
  const receipt = state.receipts.find(item => item.requestId === requestId)
  if (!receipt) return null
  if (receipt.operation !== operation || receipt.payloadHash !== hash) throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', '相同请求标识的参数已经改变', state.version)
  return receipt
}
