import type { IncomingMessage } from 'node:http'
import { ApiError } from '../../shared/contracts.ts'
export async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  if (Number(req.headers['content-length']) > limit) {
    req.resume()
    throw new ApiError(413, 'PAYLOAD_TOO_LARGE', '请求体超过上限')
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0, failed = false
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) {
        if (!failed) reject(new ApiError(413, 'PAYLOAD_TOO_LARGE', '请求体超过上限'))
        failed = true; chunks.length = 0
      } else if (!failed) chunks.push(chunk)
    })
    req.once('end', () => { if (!failed) resolve(Buffer.concat(chunks)) })
    req.once('error', reject)
    req.once('aborted', () => reject(new Error('请求已断开')))
  })
}
export async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const data = await readBody(req, 64 * 1024)
  try {
    const parsed = JSON.parse(data.toString())
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error()
    return parsed
  } catch { throw new ApiError(400, 'BAD_REQUEST', '请求必须是 JSON 对象') }
}
