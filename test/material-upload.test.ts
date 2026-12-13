import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import type { TestContext } from 'node:test'
import { ApiError } from '../shared/contracts.ts'
import { receiveUpload } from '../server/materials/upload.ts'

const boundary = 'lexiguide-test-boundary'
const sample = Buffer.from('%PDF-1.7\r\nworksheet')
const encode = (value: string) => Buffer.from(value)
const opening = (field: string) => `--${boundary}\r\nContent-Disposition: form-data; name="${field}"`
const field = (name: string, value: string) => encode(`${opening(name)}\r\n\r\n${value}\r\n`)
const file = (bytes: Buffer) => Buffer.concat([
  encode(`${opening('file')}; filename="ignored.dat"\r\nContent-Type: application/octet-stream\r\n\r\n`),
  bytes,
  encode('\r\n'),
])
const end = encode(`--${boundary}--\r\n`)

function request(chunks: Iterable<Buffer> | AsyncIterable<Buffer>) {
  return Object.assign(Readable.from(chunks, { objectMode: false }), {
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  }) as unknown as IncomingMessage
}
async function directory(t: TestContext) {
  const path = await mkdtemp(join(tmpdir(), 'lexiguide-upload-'))
  t.after(() => rm(path, { recursive: true, force: true }))
  return path
}

const status = (expected: number) => (error: unknown) => error instanceof ApiError && error.status === expected

test('multipart 接受拆包、精确上限和先文件后编号，识别类型取自内容', async t => {
  const dir = await directory(t)
  const requestId = randomUUID()
  const body = Buffer.concat([file(sample), field('requestId', requestId.toUpperCase()), end])
  const requestChunks = Array.from(body, byte => Buffer.from([byte]))
  const result = await receiveUpload(request(requestChunks), dir, sample.length, new AbortController().signal)
  assert.equal(result.requestId, requestId)
  assert.equal(result.kind, 'pdf')
  assert.equal(result.bytes, sample.length)
  assert.equal(result.hash, createHash('sha256').update(sample).digest('hex'))
  assert.deepEqual(await readFile(result.path), sample)
  assert.equal((await stat(result.path)).mode & 0o777, 0o600)
})

test('JPG 和 PNG 按文件签名进入同一暂存流程', async t => {
  const dir = await directory(t)
  const samples = [
    { kind: 'jpeg', bytes: Buffer.from('ffd8ffe000104a464946', 'hex') },
    { kind: 'png', bytes: Buffer.from('89504e470d0a1a0a0000000d', 'hex') },
  ]
  for (const { kind, bytes } of samples) {
    const result = await receiveUpload(request([field('requestId', randomUUID()), file(bytes), end]), dir, 1024, new AbortController().signal)
    assert.equal(result.kind, kind)
    assert.deepEqual(await readFile(result.path), bytes)
  }
})

test('粘贴文本统一换行、保留内文并对保存的内容计算摘要', async t => {
  const dir = await directory(t)
  const text = '中文題目\nTwo details.'
  const result = await receiveUpload(request([
    field('requestId', randomUUID()), field('text', '  中文題目\r\nTwo details.  '), end,
  ]), dir, 12000, new AbortController().signal)
  assert.equal(result.kind, 'text')
  assert.equal(result.hash, createHash('sha256').update(text).digest('hex'))
  assert.equal(await readFile(result.path, 'utf8'), text)
})

test('文件、正文和整个分块请求分别限量，失败清理临时文件', async t => {
  const dir = await directory(t)
  const id = field('requestId', randomUUID())
  const signal = new AbortController().signal
  await assert.rejects(receiveUpload(request([id, file(sample), end]), dir, sample.length - 1, signal), status(413))
  await assert.rejects(receiveUpload(request([id, field('text', 'x'.repeat(6001)), end]), dir, 12000, signal), status(413))
  await assert.rejects(receiveUpload(request([id, file(sample), end, Buffer.alloc(75 * 1024)]), dir, 1024, signal), status(413))
  assert.deepEqual(await readdir(dir), [])
})

test('拒绝错误签名、重复字段、文件和粘贴文本并存及不完整上传', async t => {
  const dir = await directory(t)
  const id = field('requestId', randomUUID())
  const signal = new AbortController().signal
  for (const content of [
    [id, file(Buffer.from('text file')), end],
    [id, id, file(sample), end],
    [id, file(sample), field('text', 'hello'), end],
    [id, file(sample)],
  ]) {
    await assert.rejects(receiveUpload(request(content), dir, 1024, signal), status(400))
    assert.deepEqual(await readdir(dir), [])
  }
})

test('中止正在接收的文件会等待暂存写入收尾并清除临时文件', async t => {
  const dir = await directory(t)
  const controller = new AbortController()
  async function* interrupted() {
    yield field('requestId', randomUUID())
    yield file(sample)
    await new Promise<void>(resolve => setImmediate(resolve))
    controller.abort()
  }
  await assert.rejects(receiveUpload(request(interrupted()), dir, 1024, controller.signal), { name: 'AbortError' })
  assert.deepEqual(await readdir(dir), [])
})
