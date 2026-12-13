import { createServer } from 'node:http'
import type { IncomingMessage } from 'node:http'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { ApiError } from '../shared/contracts.ts'
import type { CreateSessionInput, SessionOperation } from '../shared/contracts.ts'
import { CLIENT_HEADER, CLIENT_HEADER_VALUE } from '../shared/client-headers.ts'
import { TASKS } from '../shared/tasks.ts'
import type { SessionService } from './session/service.ts'
import { isMaterialSessionSource } from './session/material.ts'
import { readJson } from './http/body.ts'
import { json, sendError } from './http/errors.ts'
import { RateLimits } from './http/limits.ts'
import type { LimitConfig } from './http/limits.ts'
import { serveStatic } from './http/static.ts'
import { proxyVoice } from './http/voice-proxy.ts'
import { handleMaterialRequest, readMaterialOwner, requireMaterialOrigin } from './materials/http.ts'
import type { MaterialHttpOptions } from './materials/http.ts'

interface AppOptions {
  service?: Pick<SessionService, 'create' | 'execute' | 'get' | 'delete'> & Partial<Pick<SessionService, 'recoverCreation'>>
  materials?: MaterialHttpOptions
  host?: string; port?: number; staticDir?: string; apiKey?: string; upstream?: string; trustProxy?: boolean
  limits?: Partial<LimitConfig>; now?: () => number; log?: (value: unknown) => void; voiceTimeoutMs?: number
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
function check(ok: unknown, message = '请求参数不合法'): asserts ok { if (!ok) throw new ApiError(400, 'BAD_REQUEST', message) }
function fields(body: Record<string, unknown>, names: string[]) { check(Object.keys(body).every(key => names.includes(key))) }
function text(value: unknown, empty = false): boolean { return typeof value === 'string' && value.length <= 500 && (empty || value.trim().length > 0) }
function confidence(value: unknown) { return Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 5 }
function validateCreate(body: Record<string, unknown>): CreateSessionInput {
  const base = ['requestId', 'goalType', 'goalText', 'confidenceBefore', 'studentRef']
  check(typeof body.requestId === 'string' && UUID.test(body.requestId) && text(body.goalText) && confidence(body.confidenceBefore))
  check(body.studentRef === null || (typeof body.studentRef === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(body.studentRef)))
  if ('source' in body) {
    fields(body, [...base, 'source', 'ocrReviewed'])
    check(body.goalType === 'reading' && isMaterialSessionSource(body.source))
    check(!('ocrReviewed' in body) || body.ocrReviewed === true)
    return body as unknown as CreateSessionInput
  }
  fields(body, [...base, 'taskId'])
  const task = Object.values(TASKS).flat().find(t => t.id === body.taskId)
  check(task && task.type === body.goalType)
  return body as unknown as CreateSessionInput
}
function validateOperation(operation: string, body: Record<string, unknown>): SessionOperation {
  check(UUID.test(String(body.requestId)) && Number.isInteger(body.expectedVersion) && Number(body.expectedVersion) > 0)
  const base = ['requestId', 'expectedVersion']
  if (operation === 'turns') {
    fields(body, [...base, 'text', 'action'])
    check((text(body.text) && !('action' in body)) || (body.action === 'dont-understand' && !('text' in body)))
  } else if (operation === 'reflection') {
    fields(body, [...base, 'questionIndex', 'answer'])
    check(Number.isInteger(body.questionIndex) && Number(body.questionIndex) >= 0 && Number(body.questionIndex) <= 2 && text(body.answer, true))
  } else if (operation === 'finish') { fields(body, [...base, 'confidenceAfter']); check(confidence(body.confidenceAfter)) }
  else if (operation === 'end') fields(body, base)
  else throw new ApiError(404, 'NOT_FOUND', '接口不存在')
  return { operation, input: body } as unknown as SessionOperation
}
function ipOf(req: IncomingMessage, trust: boolean) {
  const forwarded = req.headers['x-forwarded-for']
  return trust && typeof forwarded === 'string' ? forwarded.split(',').at(-1)!.trim() : req.socket.remoteAddress ?? 'unknown'
}
export async function startApp(options: AppOptions = {}) {
  if (options.staticDir) {
    try { if (!(await stat(join(options.staticDir, 'index.html'))).isFile()) throw Error() }
    catch { throw new Error('静态入口不可用，请先运行 npm run build') }
  }
  const log = options.log ?? (value => console.error(JSON.stringify(value)))
  const limits = new RateLimits(options.limits, options.now)
  const server = createServer((req, res) => {
    const abort = new AbortController()
    res.once('close', () => { if (!res.writableFinished) abort.abort() })
    void (async () => {
      const rawPath = (req.url ?? '/').split('?', 1)[0]
      if (!rawPath.startsWith('/api/')) return serveStatic(req, res, options.staticDir, rawPath)
      const url = new URL(req.url!, 'http://localhost')
      const ip = ipOf(req, options.trustProxy ?? false)
      limits.take('global', 'all'); limits.take('ip', ip)
      if (req.method === 'GET' && url.pathname === '/api/health') {
        return json(res, 200, { ok: true, mode: options.apiKey ? 'model' : 'template', ...(options.materials ? { materials: true } : {}) })
      }
      if (req.headers[CLIENT_HEADER.toLowerCase()] !== CLIENT_HEADER_VALUE) throw new ApiError(403, 'FORBIDDEN', '缺少客户端请求头')
      if (url.pathname === '/api/materials' || url.pathname.startsWith('/api/materials/')) {
        if (!options.materials) throw new ApiError(404, 'NOT_FOUND', '材料服务未启用')
        return handleMaterialRequest(req, res, url, options.materials, abort.signal, limits, ip)
      }
      if (req.method === 'POST' && ['/api/tts', '/api/asr'].includes(url.pathname)) return proxyVoice(req, res, url, { ...options, log, timeoutMs: options.voiceTimeoutMs })
      const materials = options.materials
      const access = materials ? {
        materialOwnerId: readMaterialOwner(req, materials.signingKey),
        validateMaterialWrite: () => requireMaterialOrigin(req, materials.origin),
      } : undefined
      if (req.method === 'GET' && url.pathname === '/api/sessions') {
        const requestId = url.searchParams.get('requestId')
        if (!options.service?.recoverCreation || !access?.materialOwnerId) throw new ApiError(404, 'NOT_FOUND', '会话不存在或已过期')
        check(requestId !== null && UUID.test(requestId))
        return json(res, 200, await options.service.recoverCreation(requestId, access))
      }
      if (req.method === 'POST' && url.pathname === '/api/sessions') {
        limits.take('create', ip)
        const input = validateCreate(await readJson(req))
        if (!options.service) throw Error('会话服务未初始化')
        return json(res, 200, await options.service.create(input, abort.signal, access))
      }
      const match = url.pathname.match(/^\/api\/sessions\/([^/]+)(?:\/(turns|end|reflection|finish))?$/)
      if (!match || !UUID.test(match[1])) throw new ApiError(404, 'NOT_FOUND', '接口或会话不存在')
      if (!options.service) throw Error('会话服务未初始化')
      const id = match[1], operation = match[2]
      if (req.method === 'GET' && !operation) {
        const requestId = url.searchParams.get('requestId') ?? undefined
        check(!requestId || UUID.test(requestId))
        return json(res, 200, await options.service.get(id, requestId, access))
      }
      if (req.method === 'DELETE' && !operation) { await options.service.delete(id, access); return json(res, 200, { ok: true }) }
      if (req.method === 'POST' && operation) {
        const op = validateOperation(operation, await readJson(req))
        const current = await options.service.get(id, op.input.requestId, access)
        if (operation === 'turns' && !current.requestStatus) limits.take('session', id)
        return json(res, 200, await options.service.execute(id, op, abort.signal, access))
      }
      throw new ApiError(404, 'NOT_FOUND', '接口不存在')
    })().catch(error => { if (!abort.signal.aborted) sendError(res, error, log) })
  })
  server.headersTimeout = 10000
  server.requestTimeout = 45000
  await new Promise<void>((resolve, reject) => {
    const failed = (error: NodeJS.ErrnoException) => reject(new Error(`服务监听失败（${error.code ?? 'UNKNOWN'}），请检查端口和主机配置`))
    server.once('error', failed)
    server.listen(options.port ?? 0, options.host ?? '127.0.0.1', () => { server.off('error', failed); resolve() })
  })
  const port = (server.address() as import('node:net').AddressInfo).port
  return {
    port, server, url: `http://${options.host === '0.0.0.0' ? '127.0.0.1' : options.host ?? '127.0.0.1'}:${port}`,
    close: () => new Promise<void>(resolve => {
      const timer = setTimeout(() => server.closeAllConnections(), 10000)
      timer.unref()
      server.close(() => { clearTimeout(timer); resolve() })
      server.closeIdleConnections()
    }),
  }
}
