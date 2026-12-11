import type { ServerResponse } from 'node:http'
import { ApiError } from '../../shared/contracts.ts'
export function json(res: ServerResponse, status: number, body: unknown) {
  if (res.destroyed) return
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}
export function sendError(res: ServerResponse, error: unknown, log: (value: unknown) => void) {
  if (res.headersSent) { res.destroy(); return }
  const known = error instanceof ApiError
  if (!known) log({ event: 'request_failed', code: 'INTERNAL_ERROR' })
  json(res, known ? error.status : 500, { error: { code: known ? error.code : 'INTERNAL_ERROR', message: known ? error.message : '服务暂不可用' }, ...(known && error.currentVersion !== undefined ? { currentVersion: error.currentVersion } : {}) })
}
