import busboy from 'busboy'
import { createHash, randomUUID } from 'node:crypto'
import { open, rm } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { join } from 'node:path'
import { ApiError } from '../../shared/contracts.ts'
import type { MaterialKind } from '../../shared/materials.ts'

const MAX_TEXT = 6000
const MAX_TEXT_BYTES = MAX_TEXT * 4
const FORM_OVERHEAD = 40 * 1024
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const JPEG = Buffer.from([0xff, 0xd8, 0xff])
const PDF = Buffer.from('%PDF-')

type StagedUpload = { hash: string; kind: MaterialKind; bytes: number }
export interface MaterialUpload extends StagedUpload { requestId: string; path: string }

function badRequest(message = '上传必须包含请求编号和一份文件或文本') {
  return new ApiError(400, 'BAD_REQUEST', message)
}
function tooLarge() { return new ApiError(413, 'PAYLOAD_TOO_LARGE', '上传内容超过大小上限') }
function fileKind(prefix: Buffer): MaterialKind {
  if (prefix.subarray(0, PDF.length).equals(PDF)) return 'pdf'
  if (prefix.equals(PNG)) return 'png'
  if (prefix.subarray(0, JPEG.length).equals(JPEG)) return 'jpeg'
  throw badRequest('文件类型必须为 PDF、JPG 或 PNG')
}

async function* fileChunks(stream: AsyncIterable<Buffer>) {
  try { yield* stream }
  catch { throw badRequest('上传不完整或格式无效') }
}

export async function receiveUpload(req: IncomingMessage, directory: string, maxBytes: number, signal: AbortSignal): Promise<MaterialUpload> {
  const path = join(directory, `upload-${randomUUID()}.tmp`)
  let created = false
  let complete = false
  async function stage(chunks: AsyncIterable<Buffer> | Buffer[], kind?: MaterialKind): Promise<StagedUpload> {
    const handle = await open(path, 'wx', 0o600)
    created = true
    const hash = createHash('sha256')
    let bytes = 0
    let prefix = Buffer.alloc(0)
    try {
      for await (const chunk of chunks) {
        signal.throwIfAborted()
        bytes += chunk.length
        if (bytes > maxBytes) throw tooLarge()
        if (!kind && prefix.length < PNG.length) {
          prefix = Buffer.concat([prefix, chunk.subarray(0, PNG.length - prefix.length)])
          if (prefix.length === PNG.length) kind = fileKind(prefix)
        }
        hash.update(chunk)
        await handle.writeFile(chunk)
      }
      if (bytes === 0) throw badRequest('文件为空')
      kind ??= fileKind(prefix)
      await handle.sync()
      return { hash: hash.digest('hex'), kind, bytes }
    } finally {
      await handle.close()
    }
  }

  try {
    signal.throwIfAborted()
    if (!/^multipart\/form-data\s*(?:;|$)/i.test(req.headers['content-type'] ?? '')) {
      throw badRequest('上传必须使用 multipart/form-data 格式')
    }
    const totalLimit = Math.max(maxBytes, MAX_TEXT_BYTES) + FORM_OVERHEAD
    if (Number(req.headers['content-length']) > totalLimit) throw tooLarge()
    let parser: ReturnType<typeof busboy>
    try {
      parser = busboy({ headers: req.headers, limits: { fieldSize: MAX_TEXT_BYTES + 1, fileSize: maxBytes + 1, fields: 2, files: 1, parts: 3 } })
    } catch {
      throw badRequest('上传格式无效')
    }
    let total = 0
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        total += chunk.length
        if (total > totalLimit) callback(tooLarge())
        else callback(null, chunk)
      },
    })
    let failed: Error | undefined
    let requestId: string | undefined
    let text: string | undefined
    let fileTask: Promise<StagedUpload | undefined> | undefined
    const fail = (error: Error) => {
      if (failed) return
      failed = error
      // Busboy still marks the file stream truncated after invoking the limit listener.
      queueMicrotask(() => {
        meter.destroy(error)
        parser.destroy(error)
      })
    }
    parser.once('error', error => { failed ??= error instanceof ApiError ? error : badRequest('上传不完整或格式无效') })
    parser.on('field', (name, value, info) => {
      if (failed) return
      if (info.valueTruncated || value.length > MAX_TEXT) return fail(tooLarge())
      if (name === 'requestId' && requestId === undefined && UUID.test(value)) {
        requestId = value.toLowerCase()
        return
      }
      if (name === 'text' && text === undefined && !fileTask) {
        const normalized = value.replace(/\r\n?/g, '\n').trim()
        if (!normalized || normalized.includes('\0')) return fail(badRequest('粘贴文本为空或包含无效字符'))
        text = normalized
        return
      }
      fail(badRequest())
    })
    parser.on('file', (name, stream) => {
      if (name !== 'file' || text !== undefined || failed) {
        stream.on('error', () => {})
        stream.resume()
        return fail(badRequest())
      }
      stream.once('limit', () => fail(tooLarge()))
      // Busboy can reject the file while its temporary file is still opening.
      stream.on('error', () => {})
      fileTask = stage(fileChunks(stream as AsyncIterable<Buffer>)).catch(error => {
        fail(error instanceof Error ? error : new Error('文件写入失败'))
        return undefined
      })
    })
    for (const event of ['partsLimit', 'filesLimit', 'fieldsLimit'] as const) parser.once(event, () => fail(badRequest()))
    const disconnect = () => fail(badRequest('上传连接已断开'))
    req.once('aborted', disconnect)
    req.once('error', disconnect)
    const parsing = pipeline(meter, parser, { signal })
    req.pipe(meter)
    try {
      await parsing.catch(error => { failed ??= error })
      const stagedFile = await fileTask
      signal.throwIfAborted()
      if (failed) throw failed
      if (!requestId) throw badRequest()
      const result = text === undefined ? stagedFile : await stage([Buffer.from(text)], 'text')
      if (!result) throw badRequest()
      signal.throwIfAborted()
      complete = true
      return { requestId, path, ...result }
    } finally {
      req.unpipe(meter)
      req.off('aborted', disconnect)
      req.off('error', disconnect)
    }
  } catch (error) {
    // The HTTP layer can still send a structured error on an open connection.
    if (!req.destroyed && !req.readableEnded) req.resume()
    throw error
  } finally {
    if (!complete && created) await rm(path, { force: true })
  }
}
