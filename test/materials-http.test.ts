import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer, request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { crc32, inflateSync } from 'node:zlib'
import { createRuntime } from '../server/index.ts'
import { parseFixture } from '../server/materials/parser.ts'
import { clientHeaders } from '../shared/client-headers.ts'
import { makeReadingPdf, printedPages } from './material-pdf-fixture.ts'

const origin = 'http://localhost:5273'
const materials = '/api/materials'
const pngSignature = '89504e470d0a1a0a'
const pdf = '%PDF-1.7\nA private test source.\n%%EOF\n'
type RuntimeOptions = NonNullable<Parameters<typeof createRuntime>[0]>

function uploadForm(requestId = randomUUID(), content = pdf) {
  const form = new FormData()
  form.set('requestId', requestId)
  form.set('file', new Blob([content], { type: 'application/pdf' }), 'student-record.pdf')
  return form
}

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>(done => { resolve = done })
  return { promise, resolve }
}

function headers(method: string, cookie?: string, requestOrigin = origin) {
  const result = new Headers(clientHeaders())
  if (method === 'POST' || method === 'DELETE') result.set('origin', requestOrigin)
  if (cookie) result.set('cookie', cookie)
  return result
}

async function fixture(t: TestContext, options: RuntimeOptions = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'lexiguide-materials-http-'))
  let app: Awaited<ReturnType<typeof createRuntime>> | undefined
  t.after(async () => {
    try { await app?.close() }
    finally { await rm(dataDir, { recursive: true, force: true }) }
  })
  const start = (overrides: RuntimeOptions = {}) => createRuntime({
    mode: 'development',
    host: '127.0.0.1',
    port: 0,
    dataDir,
    materialOrigin: origin,
    materialParser: parseFixture,
    log: () => {},
    ...options,
    ...overrides,
  })
  app = await start()

  const url = () => {
    assert.ok(app, '服务应当处于运行中')
    return app.url
  }
  const send = (path: string, method = 'GET', cookie?: string, body?: FormData, requestOrigin = origin) =>
    fetch(`${url()}${path}`, { method, headers: headers(method, cookie, requestOrigin), body })
  const visitor = async () => {
    const response = await send(`${materials}/access`, 'POST')
    assert.equal(response.status, 200)
    const cookie = response.headers.get('set-cookie')
    assert.ok(cookie)
    assert.match(cookie, /;\s*HttpOnly(?:;|$)/i)
    assert.match(cookie, /;\s*SameSite=Strict(?:;|$)/i)
    assert.match(cookie, /;\s*Path=\/api(?:;|$)/i)
    assert.deepEqual(await response.json(), { ok: true })
    return cookie.split(';', 1)[0]
  }
  return {
    dataDir, url, send, visitor,
    restart: async (overrides?: RuntimeOptions) => {
      await app?.close()
      app = undefined
      app = await start(overrides)
    },
  }
}

type Fixture = Awaited<ReturnType<typeof fixture>>

async function uploaded(response: Response) {
  assert.equal(response.status, 202)
  const result = await response.json()
  assert.match(result.materialId, /^[0-9a-f-]{36}$/i)
  return result.materialId as string
}

async function waitForReady(f: Fixture, path: string, cookie: string) {
  const end = Date.now() + 2500
  let lastStatus: unknown
  do {
    const response = await f.send(path, 'GET', cookie)
    assert.equal(response.status, 200)
    const status = await response.json()
    lastStatus = status.status
    if (status.status === 'ready') return status
    assert.ok(status.status === 'queued' || status.status === 'processing', JSON.stringify(status))
    await delay(60)
  } while (Date.now() < end)
  assert.fail(`材料未在时限内进入 ready，最后状态 ${lastStatus}`)
}

function assertPng(png: Buffer) {
  assert.equal(png.subarray(0, 8).toString('hex'), pngSignature)
  const imageData: Buffer[] = []
  let lastChunk: string | undefined
  for (let offset = 8; offset < png.length;) {
    assert.ok(png.length - offset >= 12)
    const dataEnd = offset + 8 + png.readUInt32BE(offset)
    assert.ok(dataEnd + 4 <= png.length)
    lastChunk = png.toString('ascii', offset + 4, offset + 8)
    assert.equal(crc32(png.subarray(offset + 4, dataEnd)), png.readUInt32BE(dataEnd), lastChunk)
    if (lastChunk === 'IDAT') imageData.push(png.subarray(offset + 8, dataEnd))
    offset = dataEnd + 4
  }
  assert.equal(lastChunk, 'IEND')
  assert.ok(inflateSync(Buffer.concat(imageData)).length > 0)
}

/** 让真实上传抵达应用，再由本机中转关闭客户端连接并丢弃响应。 */
async function dropUploadReply(t: TestContext, upstreamUrl: string, cookie: string, body: FormData) {
  let status: number | undefined
  let capture!: (value: string) => void
  const reply = new Promise<string>(resolve => { capture = resolve })
  const relay = createServer((incoming, outgoing) => {
    const upstream = request(upstreamUrl, {
      method: incoming.method,
      path: incoming.url,
      headers: incoming.headers,
    }, response => {
      status = response.statusCode
      let payload = ''
      response.setEncoding('utf8')
      response.on('data', chunk => { payload += chunk })
      response.on('end', () => capture(payload))
      outgoing.destroy()
    })
    upstream.on('error', () => outgoing.destroy())
    incoming.pipe(upstream)
  })
  await new Promise<void>((resolve, reject) => {
    relay.once('error', reject)
    relay.listen(0, '127.0.0.1', resolve)
  })
  t.after(async () => {
    relay.closeAllConnections()
    await new Promise<void>(resolve => relay.close(() => resolve()))
  })
  const port = (relay.address() as AddressInfo).port
  await assert.rejects(fetch(`http://127.0.0.1:${port}${materials}`, {
    method: 'POST', headers: headers('POST', cookie), body, signal: AbortSignal.timeout(2000),
  }))
  assert.equal(status, 202, '中转应在应用已接受上传后才丢弃响应')
  const discarded = JSON.parse(await reply)
  assert.match(discarded.materialId, /^[0-9a-f-]{36}$/i)
  return discarded.materialId as string
}

test('材料上传通过固定解析器生成可读页面和预览，所有读写均隔离访问身份', async t => {
  const f = await fixture(t)
  const owner = await f.visitor()
  const other = await f.visitor()
  assert.notEqual(owner, other)
  const stableVisitor = await f.send(`${materials}/access`, 'POST', owner)
  assert.equal(stableVisitor.status, 200)
  const renewedCookie = stableVisitor.headers.get('set-cookie')
  if (renewedCookie) assert.equal(renewedCookie.split(';', 1)[0], owner)
  await stableVisitor.json()
  const id = await uploaded(await f.send(materials, 'POST', owner, uploadForm()))
  const materialPath = `${materials}/${id}`
  const status = await waitForReady(f, materialPath, owner)
  assert.equal(status.materialId, id)
  assert.equal(status.revision, 1)
  assert.equal(status.pageCount, 1)
  const pagePath = `${materialPath}/revisions/1/pages/1`
  const pageResponse = await f.send(pagePath, 'GET', owner)
  assert.equal(pageResponse.status, 200)
  assert.match(pageResponse.headers.get('cache-control') ?? '', /no-store/)
  const page = await pageResponse.json()
  assert.equal(page.revision, 1)
  assert.equal(page.pageNumber, 1)
  assert.equal(page.status, 'ready')
  assert.equal(page.hasPreview, true)
  assert.ok(page.segments.length > 0)
  assert.ok(page.segments.every((segment: { text: string; sourceMethod: string }) =>
    segment.text.length > 0 && segment.sourceMethod === 'fixture'))
  assert.doesNotMatch(JSON.stringify([page, status]), /student-record\.pdf|A private test source/)
  const preview = await f.send(`${pagePath}/preview`, 'GET', owner)
  assert.equal(preview.status, 200)
  assert.equal(preview.headers.get('content-type'), 'image/png')
  assert.match(preview.headers.get('cache-control') ?? '', /no-store/)
  assertPng(Buffer.from(await preview.arrayBuffer()))

  const unknown = await f.send(`${materials}/${randomUUID()}`, 'GET', other)
  assert.equal(unknown.status, 404)
  const notFound = await unknown.json()
  const offset = owner.length - 8
  const tampered = `${owner.slice(0, offset)}${owner[offset] === 'A' ? 'B' : 'A'}${owner.slice(offset + 1)}`
  for (const cookie of [undefined, other, tampered]) {
    for (const path of [materialPath, pagePath, `${pagePath}/preview`]) {
      const denied = await f.send(path, 'GET', cookie)
      assert.equal(denied.status, 404)
      assert.deepEqual(await denied.json(), notFound)
    }
  }
  const foreignDelete = await f.send(materialPath, 'DELETE', other)
  assert.equal(foreignDelete.status, 404)
  assert.deepEqual(await foreignDelete.json(), notFound)
  assert.equal((await f.send(materialPath, 'GET', owner)).status, 200)
  assert.equal((await f.send(`${materialPath}/revisions/2/pages/1`, 'GET', owner)).status, 404)
  assert.equal((await f.send(`${materialPath}/revisions/1/pages/2`, 'GET', owner)).status, 404)

  assert.equal((await f.send(materialPath, 'DELETE', owner)).status, 200)
  assert.equal((await f.send(materialPath, 'DELETE', owner)).status, 200)
  assert.equal((await f.send(materialPath, 'GET', owner)).status, 404)
  assert.equal((await f.send(pagePath, 'GET', owner)).status, 404)
  const directory = join(f.dataDir, 'materials', id)
  await assert.rejects(access(join(directory, 'source')), { code: 'ENOENT' })
  await assert.rejects(access(join(directory, 'pages')), { code: 'ENOENT' })
})

test('材料写操作要求受信任来源和上传身份，拒绝超限载荷及错误类型', async t => {
  const f = await fixture(t, { materialMaxBytes: 1024 })
  assert.equal((await fetch(`${f.url()}${materials}/access`, { method: 'POST', headers: { origin } })).status, 403)
  assert.equal((await f.send(`${materials}/access`, 'POST', undefined, undefined, 'https://foreign.invalid')).status, 403)
  assert.equal((await fetch(`${f.url()}${materials}/access`, { method: 'POST', headers: clientHeaders() })).status, 403)
  assert.equal((await f.send(materials, 'POST', undefined, uploadForm())).status, 403)
  const owner = await f.visitor()
  assert.equal((await f.send(materials, 'POST', owner, uploadForm(), 'https://foreign.invalid')).status, 403)
  const oversized = await f.send(materials, 'POST', owner, uploadForm(randomUUID(), `%PDF-1.7\n${'0'.repeat(2048)}`))
  assert.equal(oversized.status, 413)
  assert.equal((await oversized.json()).error.code, 'PAYLOAD_TOO_LARGE')
  assert.equal((await f.send(materials, 'POST', owner, uploadForm(randomUUID(), 'Not a PDF'))).status, 400)
  const paste = new FormData()
  paste.set('requestId', randomUUID())
  paste.set('text', 'A line typed by the student.')
  const id = await uploaded(await f.send(materials, 'POST', owner, paste))
  const materialPath = `${materials}/${id}`
  assert.equal((await f.send(materialPath, 'DELETE', owner, undefined, 'https://foreign.invalid')).status, 403)
  await waitForReady(f, materialPath, owner)
})

test('材料功能未开启时路由不可用，远端 HTTPS 来源的访客凭据带 Secure', async t => {
  const f = await fixture(t, { materialOrigin: undefined })
  assert.equal((await f.send(`${materials}/access`, 'POST')).status, 404)
  const httpsOrigin = 'https://lexiguide.example'
  await f.restart({ materialOrigin: httpsOrigin })
  assert.equal((await f.send(`${materials}/access`, 'POST')).status, 403)
  const approved = await f.send(`${materials}/access`, 'POST', undefined, undefined, httpsOrigin)
  assert.equal(approved.status, 200)
  assert.match(approved.headers.get('set-cookie') ?? '', /;\s*Secure(?:;|$)/i)
})

test('生产静态目录覆盖材料目录时拒绝启用材料功能', async t => {
  const root = await mkdtemp(join(tmpdir(), 'lexiguide-materials-static-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const staticDir = join(root, 'dist')
  const dataDir = join(staticDir, 'private')
  await mkdir(staticDir, { recursive: true })
  await writeFile(join(staticDir, 'index.html'), '<h1>LexiGuide</h1>')
  await assert.rejects(async () => {
    const app = await createRuntime({
      mode: 'production', host: '127.0.0.1', port: 0, staticDir, dataDir,
      materialOrigin: 'https://lexiguide.example', log: () => {},
    })
    await app.close()
  }, /材料目录必须位于静态文件目录之外/)
  await assert.rejects(access(join(dataDir, 'materials', '.visitor-key')), { code: 'ENOENT' })
})

test('上传响应丢失可用原请求重试，同一身份的回执和页面跨重启保留', async t => {
  const f = await fixture(t)
  const owner = await f.visitor()
  const requestId = randomUUID()
  const discardedId = await dropUploadReply(t, f.url(), owner, uploadForm(requestId))
  const id = await uploaded(await f.send(materials, 'POST', owner, uploadForm(requestId)))
  assert.equal(id, discardedId)
  const path = `${materials}/${id}`
  const status = await waitForReady(f, path, owner)
  const pagePath = `${path}/revisions/1/pages/1`
  const page = await (await f.send(pagePath, 'GET', owner)).json()

  await f.restart()
  assert.deepEqual(await (await f.send(path, 'GET', owner)).json(), status)
  assert.deepEqual(await (await f.send(pagePath, 'GET', owner)).json(), page)
  assert.equal(await uploaded(await f.send(materials, 'POST', owner, uploadForm(requestId))), id)
  const conflict = await f.send(materials, 'POST', owner, uploadForm(requestId, '%PDF-1.7\nOther text\n%%EOF\n'))
  assert.equal(conflict.status, 409)
  assert.equal((await conflict.json()).error.code, 'IDEMPOTENCY_CONFLICT')
  const other = await f.visitor()
  const otherId = await uploaded(await f.send(materials, 'POST', other, uploadForm(requestId)))
  assert.notEqual(otherId, id)
  assert.equal((await f.send(path, 'GET', other)).status, 404)
})

test('服务停止时未完成的处理可在新运行时恢复', async t => {
  const started = deferred()
  const f = await fixture(t, { materialParser: async ({ signal }) => {
    started.resolve()
    await delay(60_000, undefined, { signal, ref: false })
    throw new Error('夹具应在重启时收到取消')
  } })
  const owner = await f.visitor()
  const requestId = randomUUID()
  const originalPdf = makeReadingPdf().toString('ascii')
  const id = await uploaded(await f.send(materials, 'POST', owner, uploadForm(requestId, originalPdf)))
  await started.promise
  const path = `${materials}/${id}`
  assert.equal((await (await f.send(path, 'GET', owner)).json()).status, 'processing')
  await f.restart({ materialParser: undefined })
  const restored = await waitForReady(f, path, owner)
  assert.equal(restored.materialId, id)
  const restoredPage = await (await f.send(`${path}/revisions/1/pages/1`, 'GET', owner)).json()
  assert.deepEqual(restoredPage.segments.map((segment: { text: string }) => segment.text), printedPages[0])
  assert.equal(await uploaded(await f.send(materials, 'POST', owner, uploadForm(requestId, originalPdf))), id)
})

test('删除处理中材料后，迟到的解析结果无法发布或在重启后恢复', async t => {
  const started = deferred()
  const late = deferred()
  let attempts = 0
  const f = await fixture(t, { materialParser: async () => {
    if (++attempts === 1) {
      started.resolve()
      await late.promise
    }
    return { pages: [{
      pageNumber: 1, status: 'ready', segments: [
        { segmentId: 'p1-s1', order: 0, text: 'Late result.', lang: 'en', sourceMethod: 'fixture', quality: 'ready' },
      ],
    }] }
  } })
  const owner = await f.visitor()
  const requestId = randomUUID()
  const id = await uploaded(await f.send(materials, 'POST', owner, uploadForm(requestId)))
  const path = `${materials}/${id}`
  try {
    await started.promise
    assert.equal((await f.send(path, 'DELETE', owner)).status, 200)
    assert.equal((await f.send(path, 'GET', owner)).status, 404)
  } finally {
    late.resolve()
  }
  const nextId = await uploaded(await f.send(materials, 'POST', owner, uploadForm()))
  await waitForReady(f, `${materials}/${nextId}`, owner)
  assert.equal((await f.send(path, 'GET', owner)).status, 404)
  await f.restart({ materialParser: undefined })
  assert.equal((await f.send(path, 'GET', owner)).status, 404)
  assert.equal((await f.send(`${path}/revisions/1/pages/1`, 'GET', owner)).status, 404)
  assert.equal((await f.send(path, 'DELETE', owner)).status, 200)
  assert.equal((await f.send(materials, 'POST', owner, uploadForm(requestId))).status, 404)
})
