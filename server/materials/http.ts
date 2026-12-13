import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { ApiError } from '../../shared/contracts.ts'
import { json } from '../http/errors.ts'
import type { RateLimits } from '../http/limits.ts'
import type { MaterialService } from './service.ts'

export type MaterialHttpOptions = { service: MaterialService; origin: string; signingKey: Buffer; onDeleted?: (materialId: string) => Promise<void> }

const COOKIE = 'lexiguide_material_visitor'
const COOKIE_SECONDS = 30 * 24 * 60 * 60
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const SIGNATURE = /^[a-zA-Z0-9_-]{43}$/
const MATERIAL_PATH = /^\/api\/materials\/([^/]+)(?:\/revisions\/([1-9]\d*)\/pages\/([1-9]\d*)(\/preview)?)?$/

function notFound() {
  return new ApiError(404, 'NOT_FOUND', '材料不存在或不可访问')
}

function sign(owner: string, key: Buffer) {
  return createHmac('sha256', key).update('lexiguide-material-visitor:').update(owner).digest('base64url')
}

export function readMaterialOwner(req: IncomingMessage, key: Buffer): string | undefined {
  const prefix = `${COOKIE}=`
  const cookies = req.headers.cookie?.split(';').map(cookie => cookie.trim()).filter(cookie => cookie.startsWith(prefix))
  if (cookies?.length !== 1) return
  const [owner, signature, extra] = cookies[0].slice(prefix.length).split('.')
  if (extra !== undefined || !UUID.test(owner) || !SIGNATURE.test(signature ?? '')) return
  if (timingSafeEqual(Buffer.from(signature), Buffer.from(sign(owner, key)))) return owner
}

export function requireMaterialOrigin(req: IncomingMessage, origin: string) {
  if (req.headers.origin !== origin) throw new ApiError(403, 'FORBIDDEN', '材料写操作需要配置的同源请求')
}

function setOwner(res: ServerResponse, owner: string, options: MaterialHttpOptions) {
  const origin = new URL(options.origin)
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
  const secure = origin.protocol === 'http:' && loopback ? '' : '; Secure'
  const token = `${owner}.${sign(owner, options.signingKey)}`
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/api; Max-Age=${COOKIE_SECONDS}${secure}`)
}

function sendPreview(res: ServerResponse, preview: Buffer) {
  if (res.destroyed) return
  res.writeHead(200, {
    'content-type': 'image/png',
    'content-length': preview.byteLength,
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(preview)
}

export async function handleMaterialRequest(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  options: MaterialHttpOptions,
  signal: AbortSignal,
  limits: RateLimits,
  ip: string,
): Promise<void> {
  const { service, origin, signingKey } = options
  const { pathname } = url
  const { method } = req
  if (method === 'POST' || method === 'DELETE') requireMaterialOrigin(req, origin)

  const owner = readMaterialOwner(req, signingKey)
  if (method === 'POST' && pathname === '/api/materials/access') {
    limits.take('materialAccess', ip)
    setOwner(res, owner ?? randomUUID(), options)
    return json(res, 200, { ok: true })
  }
  if (method === 'POST' && pathname === '/api/materials') {
    if (!owner) throw new ApiError(403, 'FORBIDDEN', '请先建立材料访问会话')
    limits.take('materialUpload', `ip:${ip}`)
    limits.take('materialUpload', `owner:${owner}`)
    return json(res, 202, await service.upload(owner, req, signal))
  }

  const match = pathname.match(MATERIAL_PATH)
  if (!owner || !match || !UUID.test(match[1])) throw notFound()
  const [, id, rawRevision, rawPage, preview] = match
  if (method === 'DELETE' && rawRevision === undefined) {
    await service.delete(owner, id)
    await options.onDeleted?.(id)
    return json(res, 200, { ok: true })
  }
  if (method !== 'GET') throw notFound()
  limits.take('materialRead', owner)
  if (rawRevision === undefined) return json(res, 200, await service.status(owner, id))

  const revision = Number(rawRevision)
  const page = Number(rawPage)
  if (!Number.isSafeInteger(revision) || !Number.isSafeInteger(page)) throw notFound()
  if (preview) return sendPreview(res, await service.preview(owner, id, revision, page))
  return json(res, 200, await service.page(owner, id, revision, page))
}
