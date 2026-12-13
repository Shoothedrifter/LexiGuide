import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { createRuntime } from '../server/index.ts'
import type { MaterialParser, ParsedMaterialPage } from '../server/materials/parser.ts'
import { clientHeaders } from '../shared/client-headers.ts'
import type { MaterialPage, MaterialStatusResponse } from '../shared/materials.ts'
import { imageMark, makeOcrFixtures, passages } from './material-ocr-fixture.ts'

const origin = 'http://localhost:5273'
const materials = '/api/materials'
const executable = process.env.TESSERACT_PATH?.trim() || 'tesseract'
const engine = spawnSync(executable, ['--list-langs'], { encoding: 'utf8', timeout: 3000 })
const unavailable = engine.status !== 0 || !/^eng[ \t\r]*$/m.test(engine.stdout ?? '')
  ? '本机未找到可用的 Tesseract 英文语言数据（eng）'
  : false
const fixtures = makeOcrFixtures()
type FixtureName = keyof typeof fixtures

async function fixture(t: TestContext, tesseractPath = executable, parser?: MaterialParser) {
  const dataDir = await mkdtemp(join(tmpdir(), 'lexiguide-ocr-integration-'))
  function start(materialParser?: MaterialParser) {
    return createRuntime({
      mode: 'development', host: '127.0.0.1', port: 0, dataDir, tesseractPath,
      materialOrigin: origin, materialParser, log: () => {},
    })
  }
  let app: Awaited<ReturnType<typeof createRuntime>> | undefined
  t.after(async () => {
    try { await app?.close() }
    finally { await rm(dataDir, { recursive: true, force: true }) }
  })
  app = await start(parser)
  function request(url: string, method = 'GET', cookie?: string, body?: FormData) {
    assert.ok(app)
    const headers = new Headers(clientHeaders())
    if (method !== 'GET') headers.set('origin', origin)
    if (cookie) headers.set('cookie', cookie)
    return fetch(app.url + url, { method, headers, body, signal: AbortSignal.timeout(10000) })
  }

  async function visitor() {
    const response = await request(`${materials}/access`, 'POST')
    assert.equal(response.status, 200)
    const cookie = response.headers.get('set-cookie')
    assert.ok(cookie)
    await response.json()
    return cookie.split(';', 1)[0]
  }

  async function enqueue(name: FixtureName, cookie: string) {
    const type = name.endsWith('.pdf') ? 'application/pdf' : name.endsWith('.jpg') ? 'image/jpeg' : 'image/png'
    const form = new FormData()
    form.set('requestId', randomUUID())
    form.set('file', new Blob([Uint8Array.from(fixtures[name])], { type }), name)
    const response = await request(materials, 'POST', cookie, form)
    assert.equal(response.status, 202)
    const queued = await response.json() as MaterialStatusResponse
    return { ...queued, url: `${materials}/${queued.materialId}` }
  }

  async function waitForStatus(url: string, cookie: string, wanted?: (status: MaterialStatusResponse) => boolean) {
    let status: MaterialStatusResponse | undefined
    for (const deadline = Date.now() + 8000; Date.now() < deadline; await delay(200)) {
      const result = await request(url, 'GET', cookie)
      assert.equal(result.status, 200)
      status = await result.json() as MaterialStatusResponse
      const finished = status.status !== 'queued' && status.status !== 'processing'
      if (finished || wanted?.(status)) return { ...status, url }
    }
    assert.fail(`OCR did not finish: ${JSON.stringify(status)}`)
  }

  async function upload(name: FixtureName, cookie: string) {
    const { url } = await enqueue(name, cookie)
    return waitForStatus(url, cookie)
  }

  async function readPage(status: Awaited<ReturnType<typeof upload>>, cookie: string, pageNumber = 1) {
    const pageUrl = `${status.url}/revisions/${status.revision}/pages/${pageNumber}`
    const response = await request(pageUrl, 'GET', cookie)
    assert.equal(response.status, 200)
    const page = await response.json() as MaterialPage
    return { page, pageUrl }
  }
  async function restart(materialParser?: MaterialParser) {
    await app?.close()
    app = await start(materialParser)
  }

  return { request, visitor, enqueue, upload, readPage, waitForStatus, restart }
}

function publishedPage(pageNumber: number, text: string, preview = fixtures['worksheet.png']): ParsedMaterialPage {
  return {
    pageNumber, status: 'ready', preview,
    segments: [{ segmentId: `p${pageNumber}-s1`, order: 1, text, lang: 'en', sourceMethod: 'pdf', quality: 'ready' }],
  }
}

async function previewMark(response: Response) {
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'image/png')
  assert.match(response.headers.get('cache-control') ?? '', /private.*no-store/)
  const image = await loadImage(Buffer.from(await response.arrayBuffer()))
  assert.ok(image.width > 600 && image.height > 400)
  const canvas = createCanvas(image.width, image.height)
  const context = canvas.getContext('2d')
  context.drawImage(image, 0, 0)
  const [r, g, b, a] = context.getImageData(Math.floor(image.width * imageMark.x), Math.floor(image.height * imageMark.y), 1, 1).data
  assert.equal(a, 255)
  return { r, g, b }
}

function assertReadable(page: MaterialPage, sentence: string, sourceMethod: 'ocr' | 'pdf') {
  const segment = page.segments.find(candidate => candidate.text.includes(sentence))
  assert.ok(segment, JSON.stringify(page))
  assert.equal(segment.sourceMethod, sourceMethod)
  assert.equal(segment.quality, 'ready')
  if (sourceMethod === 'ocr') {
    assert.ok(segment.boxes?.length)
    for (const { x, y, width, height } of segment.boxes) {
      assert.ok(x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= 1.001 && y + height <= 1.001)
    }
  }
}

test('真实本地 OCR 从 PNG、JPG 和扫描 PDF 保留可朗读的否定词及题号，原图预览仅对所有者可见', { skip: unavailable }, async t => {
  const f = await fixture(t)
  const owner = await f.visitor()
  const outsider = await f.visitor()
  const cases = [
    { name: 'worksheet.png', type: 'png', sentence: passages.png },
    { name: 'homework.jpg', type: 'jpeg', sentence: passages.jpeg },
    { name: 'rotated.jpg', type: 'jpeg', sentence: passages.jpeg },
    { name: 'scanned.pdf', type: 'pdf', sentence: passages.scan },
  ] as const
  for (const { name, type, sentence } of cases) {
    const status = await f.upload(name, owner)
    assert.equal(status.status, 'ready', JSON.stringify(status))
    assert.equal(status.kind, type)
    assert.equal(status.pageCount, 1)
    const { page, pageUrl } = await f.readPage(status, owner)
    assertReadable(page, sentence, 'ocr')
    const mark = await previewMark(await f.request(`${pageUrl}/preview`, 'GET', owner))
    assert.ok(type === 'jpeg' ? mark.r > mark.b + 45 : mark.b > mark.r + 45)
    assert.equal((await f.request(pageUrl, 'GET', outsider)).status, 404)
    assert.equal((await f.request(`${pageUrl}/preview`, 'GET', outsider)).status, 404)
    assert.equal((await f.request(`${pageUrl}/preview`)).status, 404)
  }
})

test('混合 PDF 逐页选择文字层或 OCR，只有图形时保留原图并提示检查', { skip: unavailable }, async t => {
  const f = await fixture(t)
  const owner = await f.visitor()
  const mixed = await f.upload('mixed.pdf', owner)
  assert.equal(mixed.status, 'ready', JSON.stringify(mixed))
  assert.equal(mixed.pageCount, 2)
  assertReadable((await f.readPage(mixed, owner)).page, passages.text, 'pdf')
  assertReadable((await f.readPage(mixed, owner, 2)).page, passages.scan, 'ocr')

  const blank = await f.upload('blank.png', owner)
  const { page, pageUrl } = await f.readPage(blank, owner)
  assert.equal(page.status, 'needs_review')
  assert.deepEqual(page.segments, [])
  const mark = await previewMark(await f.request(`${pageUrl}/preview`, 'GET', owner))
  assert.ok(mark.b > mark.r + 45)
})

test('缺少本地 OCR 引擎时保留原图并提供可区分的提示', async t => {
  const f = await fixture(t, join(tmpdir(), `missing-tesseract-${randomUUID()}`))
  const owner = await f.visitor()
  const status = await f.upload('worksheet.png', owner)
  assert.equal(status.status, 'needs_review', JSON.stringify(status))
  const { page, pageUrl } = await f.readPage(status, owner)
  assert.equal(page.status, 'needs_review')
  assert.equal(page.ocrIssue, 'OCR_UNAVAILABLE')
  assert.deepEqual(page.segments, [])
  const mark = await previewMark(await f.request(`${pageUrl}/preview`, 'GET', owner))
  assert.ok(mark.b > mark.r + 45)
})

test('扫描 PDF 仍在处理时可以阅读已发布页面和原图', async t => {
  let release!: () => void
  const wait = new Promise<void>(resolve => { release = resolve })
  const first = publishedPage(1, 'The first page can already be read.')
  const second = publishedPage(2, 'The second page took longer.')
  const f = await fixture(t, executable, async ({ onPage }) => {
    assert.ok(onPage)
    await onPage(first, 2)
    await wait
    await onPage(second, 2)
    return { pages: [first, second] }
  })
  try {
    const owner = await f.visitor()
    const { url, revision } = await f.enqueue('scanned.pdf', owner)
    const working = await f.waitForStatus(url, owner, status => status.pages.length === 1)
    assert.equal(working.status, 'processing', JSON.stringify(working))
    assert.equal(working.pageCount, 2)
    assert.deepEqual(working.pages, [{ pageNumber: 1, status: 'ready', hasPreview: true }])
    const { page, pageUrl } = await f.readPage(working, owner)
    assertReadable(page, first.segments[0].text, 'pdf')
    await previewMark(await f.request(`${pageUrl}/preview`, 'GET', owner))
    assert.equal((await f.request(`${url}/revisions/${revision}/pages/2`, 'GET', owner)).status, 404)

    release()
    const done = await f.waitForStatus(url, owner)
    assert.equal(done.status, 'ready')
    assert.equal(done.pages.length, 2)
    assertReadable((await f.readPage(done, owner, 2)).page, second.segments[0].text, 'pdf')
  } finally { release() }
})

test('重启恢复解析时保留同一版本已发布页面的文字和原图', async t => {
  const first = publishedPage(1, 'Keep the text already shown to the student.')
  const f = await fixture(t, executable, async ({ onPage, signal }) => {
    assert.ok(onPage)
    await onPage(first, 2)
    await delay(30000, undefined, { signal, ref: false })
    assert.fail('关闭服务时应取消正在处理的任务')
  })
  const owner = await f.visitor()
  const { url, revision } = await f.enqueue('scanned.pdf', owner)
  const working = await f.waitForStatus(url, owner, status => status.pages.length === 1)
  assert.equal(working.status, 'processing', JSON.stringify(working))
  const replacement = publishedPage(1, 'Different output from a repeat attempt.', fixtures['blank.png'])
  const second = publishedPage(2, 'The unfinished page is published after restart.')
  await f.restart(async ({ onPage }) => {
    assert.ok(onPage)
    await onPage(replacement, 2)
    await onPage(second, 2)
    return { pages: [replacement, second] }
  })
  const done = await f.waitForStatus(url, owner)
  assert.equal(done.status, 'ready', JSON.stringify(done))
  assert.equal(done.revision, revision)
  const { page, pageUrl } = await f.readPage(done, owner)
  assert.deepEqual(page.segments, first.segments)
  const preview = await f.request(`${pageUrl}/preview`, 'GET', owner)
  assert.equal(preview.status, 200)
  assert.deepEqual(Buffer.from(await preview.arrayBuffer()), first.preview)
  assertReadable((await f.readPage(done, owner, 2)).page, second.segments[0].text, 'pdf')
})
