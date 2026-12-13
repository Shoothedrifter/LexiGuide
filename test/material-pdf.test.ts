import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { createRuntime } from '../server/index.ts'
import { clientHeaders } from '../shared/client-headers.ts'
import type { MaterialPage, MaterialStatusResponse } from '../shared/materials.ts'
import { makeGraphicOnlyPdf, makeReadingPdf, paper, printedPages } from './material-pdf-fixture.ts'

const origin = 'http://localhost:5273'
const path = '/api/materials'

async function fixture(t: TestContext) {
  const root = await mkdtemp(join(tmpdir(), 'lexiguide-real-pdf-'))
  let app: Awaited<ReturnType<typeof createRuntime>> | undefined
  t.after(async () => {
    try { await app?.close() }
    finally { await rm(root, { recursive: true, force: true }) }
  })
  const staticDir = join(root, 'dist')
  await mkdir(staticDir)
  await writeFile(join(staticDir, 'index.html'), '<!doctype html><title>PDF integration fixture</title>')
  app = await createRuntime({
    mode: 'production', host: '127.0.0.1', port: 0, staticDir, dataDir: join(root, 'data'),
    materialOrigin: origin, log: () => {},
  })
  const appUrl = app.url

  function request(url: string, method = 'GET', cookie?: string, body?: FormData) {
    const headers = new Headers(clientHeaders())
    if (method !== 'GET') headers.set('origin', origin)
    if (cookie) headers.set('cookie', cookie)
    return fetch(appUrl + url, { method, headers, body, signal: AbortSignal.timeout(10000) })
  }

  async function visitor() {
    const response = await request(`${path}/access`, 'POST')
    assert.equal(response.status, 200)
    const cookie = response.headers.get('set-cookie')
    assert.ok(cookie)
    await response.json()
    return cookie.split(';', 1)[0]
  }

  async function upload(pdf: Buffer, cookie: string) {
    const form = new FormData()
    form.set('requestId', randomUUID())
    form.set('file', new Blob([Uint8Array.from(pdf)], { type: 'application/pdf' }), 'worksheet.pdf')
    const response = await request(path, 'POST', cookie, form)
    assert.equal(response.status, 202)
    const queued = await response.json() as MaterialStatusResponse
    assert.equal(queued.status, 'queued')
    const url = `${path}/${queued.materialId}`
    let lastStatus: MaterialStatusResponse | undefined
    for (const deadline = Date.now() + 10000; Date.now() < deadline; await delay(250)) {
      const statusResponse = await request(url, 'GET', cookie)
      assert.equal(statusResponse.status, 200)
      lastStatus = await statusResponse.json() as MaterialStatusResponse
      if (lastStatus.status !== 'queued' && lastStatus.status !== 'processing') return { ...lastStatus, url }
    }
    assert.fail(`PDF did not finish processing: ${JSON.stringify(lastStatus)}`)
  }

  return { request, visitor, upload }
}

async function previewMark(response: Response) {
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'image/png')
  assert.match(response.headers.get('cache-control') ?? '', /no-store/)
  const png = Buffer.from(await response.arrayBuffer())
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  const image = await loadImage(png)
  assert.ok(image.width >= paper.width && image.height >= paper.height)
  assert.ok(Math.abs(image.width / image.height - paper.width / paper.height) < 0.01)
  const canvas = createCanvas(image.width, image.height)
  const context = canvas.getContext('2d')
  context.drawImage(image, 0, 0)
  const x = Math.floor(paper.markX / paper.width * image.width)
  const y = Math.floor((1 - paper.markY / paper.height) * image.height)
  const [r, g, b, a] = context.getImageData(x, y, 1, 1).data
  assert.equal(a, 255)
  return { r, g, b }
}

test('真实双页 PDF 按原文顺序提取段落、保留否定与数量，并发布各自的授权原页预览', async t => {
  const f = await fixture(t)
  const owner = await f.visitor()
  const outsider = await f.visitor()
  const material = await f.upload(makeReadingPdf(), owner)
  assert.equal(material.status, 'ready', JSON.stringify(material))
  assert.equal(material.kind, 'pdf')
  assert.equal(material.pageCount, printedPages.length)
  assert.deepEqual(material.pages, [
    { pageNumber: 1, status: 'ready', hasPreview: true },
    { pageNumber: 2, status: 'ready', hasPreview: true },
  ])
  const marks = []
  for (const [index, paragraphs] of printedPages.entries()) {
    const pageNumber = index + 1
    const pageUrl = `${material.url}/revisions/${material.revision}/pages/${pageNumber}`
    const response = await f.request(pageUrl, 'GET', owner)
    assert.equal(response.status, 200)
    const page = await response.json() as MaterialPage
    assert.equal(page.materialId, material.materialId)
    assert.equal(page.pageNumber, pageNumber)
    assert.deepEqual(page.segments.map(segment => segment.text), paragraphs)
    assert.deepEqual(page.segments.map(segment => segment.order), [1, 2, 3])
    assert.ok(page.segments.every(segment => segment.sourceMethod === 'pdf' && segment.quality === 'ready'))
    marks.push(await previewMark(await f.request(`${pageUrl}/preview`, 'GET', owner)))
    assert.equal((await f.request(pageUrl, 'GET', outsider)).status, 404)
    assert.equal((await f.request(`${pageUrl}/preview`)).status, 404)
  }
  assert.ok(marks[0].b > marks[0].r + 50, '第 1 页必须包含 PDF 原文的蓝色标记')
  assert.ok(marks[1].r > marks[1].b + 50, '第 2 页必须包含 PDF 原文的红色标记')
  assert.equal((await f.request(`${material.url}/revisions/${material.revision}/pages/3`, 'GET', owner)).status, 404)
})

test('图形页提供原页预览并标记待检查，超出页数的 PDF 不发布任何页面', async t => {
  const f = await fixture(t)
  const owner = await f.visitor()
  const graphic = await f.upload(makeGraphicOnlyPdf(), owner)
  assert.equal(graphic.status, 'needs_review', JSON.stringify(graphic))
  assert.equal(graphic.pageCount, 1)
  const graphicPageUrl = `${graphic.url}/revisions/${graphic.revision}/pages/1`
  const response = await f.request(graphicPageUrl, 'GET', owner)
  assert.equal(response.status, 200)
  const page = await response.json() as MaterialPage
  assert.deepEqual(page.segments, [])
  assert.equal(page.status, 'needs_review')
  const mark = await previewMark(await f.request(`${graphicPageUrl}/preview`, 'GET', owner))
  assert.ok(mark.b > mark.r + 50, '无法提取文字时仍保留图形预览')

  const overLimit = await f.upload(makeReadingPdf(11), owner)
  assert.equal(overLimit.status, 'failed', JSON.stringify(overLimit))
  assert.equal(overLimit.errorCode, 'PDF_PAGE_LIMIT')
  assert.deepEqual(overLimit.pages, [])
  assert.equal((await f.request(`${overLimit.url}/revisions/${overLimit.revision}/pages/1/preview`, 'GET', owner)).status, 404)
})
