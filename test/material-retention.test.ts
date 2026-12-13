import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createRuntime } from '../server/index.ts'
import { createDocumentParser } from '../server/materials/document.ts'
import type { MaterialParser } from '../server/materials/parser.ts'
import { clientHeaders } from '../shared/client-headers.ts'
import type { SessionResponse } from '../shared/contracts.ts'
import type { MaterialStatusResponse } from '../shared/materials.ts'
import { makeReadingPdf } from './material-pdf-fixture.ts'

const origin = 'http://localhost:5273'
const materials = '/api/materials'
const sessions = '/api/sessions'
const minuteMs = 60_000
const dayMs = 86_400_000

async function expectStatus(response: Response, status: number) {
  await response.arrayBuffer()
  assert.equal(response.status, status, response.url)
}

async function fixture(t: TestContext, options: { materialParser?: MaterialParser; materialRetentionDays?: number; release?: () => void } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'lexiguide-retention-'))
  const staticDir = join(dataDir, 'dist')
  await mkdir(staticDir)
  await writeFile(join(staticDir, 'index.html'), '<!doctype html><title>Retention test</title>')
  const start = () => createRuntime({
    mode: 'production', host: '127.0.0.1', port: 0, dataDir, staticDir,
    apiKey: undefined, materialOrigin: origin, allowMaterialModel: false, log: () => {},
    ...(options.materialParser ? { materialParser: options.materialParser } : {}),
    ...(options.materialRetentionDays ? { materialRetentionDays: options.materialRetentionDays } : {}),
  })
  let app = await start()
  t.after(async () => {
    options.release?.()
    try { await app.close() }
    finally { await rm(dataDir, { recursive: true, force: true }) }
  })

  async function request(path: string, owner?: string, method = 'GET', body?: FormData | object) {
    const headers = new Headers(clientHeaders(body !== undefined && !(body instanceof FormData)))
    if (owner) headers.set('cookie', owner)
    if (method !== 'GET') headers.set('origin', origin)
    return fetch(app.url + path, {
      method, headers, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(5000),
    })
  }

  async function visitor() {
    const response = await request(`${materials}/access`, undefined, 'POST')
    assert.equal(response.status, 200)
    const cookie = response.headers.get('set-cookie')
    assert.ok(cookie)
    await response.json()
    return cookie.split(';', 1)[0]
  }

  async function upload(owner: string) {
    const body = new FormData()
    body.set('requestId', randomUUID())
    body.set('file', new Blob([Uint8Array.from(makeReadingPdf())], { type: 'application/pdf' }), 'synthetic-worksheet.pdf')
    const response = await request(materials, owner, 'POST', body)
    assert.equal(response.status, 202)
    return await response.json() as MaterialStatusResponse
  }

  async function ready(materialId: string, owner: string) {
    for (let attempt = 0; attempt < 35; attempt++) {
      const response = await request(`${materials}/${materialId}`, owner)
      assert.equal(response.status, 200)
      const status = await response.json() as MaterialStatusResponse
      if (status.status === 'ready') return status
      assert.notEqual(status.status, 'failed', JSON.stringify(status))
      await delay(150)
    }
    assert.fail('合成 PDF 未完成解析')
  }

  async function openGuide(materialId: string, owner: string) {
    const input = {
      source: { kind: 'material', materialId, revision: 1, pageNumber: 1, segmentIds: ['p1-s2'] },
      requestId: randomUUID(), goalType: 'reading', goalText: 'Find which details describe the seedlings.',
      confidenceBefore: 3, studentRef: null,
    }
    const response = await request(sessions, owner, 'POST', input)
    assert.equal(response.status, 200)
    const { session } = await response.json() as SessionResponse
    return { input, session, path: `${sessions}/${session.sessionId}`, file: join(dataDir, 'sessions', `${session.sessionId}.json`) }
  }

  async function restart() {
    await app.close()
    app = await start()
  }

  return { dataDir, request, visitor, upload, ready, openGuide, restart }
}

type Fixture = Awaited<ReturnType<typeof fixture>>
type Guided = Awaited<ReturnType<Fixture['openGuide']>>

async function expectUnavailable(f: Fixture, owner: string, guide: Guided) {
  const materialPath = `${materials}/${guide.input.source.materialId}`
  const pagePath = `${materialPath}/revisions/1/pages/1`
  const receiptPath = `${sessions}?requestId=${guide.input.requestId}`
  for (const path of [materialPath, pagePath, `${pagePath}/preview`, guide.path, receiptPath, `${guide.path}?requestId=${guide.input.requestId}`]) {
    await expectStatus(await f.request(path, owner), 404)
  }
  await expectStatus(await f.request(sessions, owner, 'POST', guide.input), 404)
  for (const [operation, data] of [
    ['turns', { text: 'The students checked their seedlings.' }],
    ['end', {}],
    ['reflection', { questionIndex: 0, answer: 'I checked the details again.' }],
    ['finish', { confidenceAfter: 4 }],
  ] as const) {
    await expectStatus(await f.request(`${guide.path}/${operation}`, owner, 'POST', {
      ...data, requestId: randomUUID(), expectedVersion: guide.session.version,
    }), 404)
  }
}

async function expectMissing(path: string) {
  await assert.rejects(access(path), { code: 'ENOENT' })
}

test('删除材料立即关闭原页、预览、会话与回执，并清除已存的关联文件', async t => {
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  const parse = createDocumentParser('tesseract')
  const f = await fixture(t, { release, materialParser: async input => { await gate; return parse(input) } })
  const owner = await f.visitor()
  const other = await f.visitor()
  const uploaded = await f.upload(owner)
  const materialPath = `${materials}/${uploaded.materialId}`
  const directory = join(f.dataDir, 'materials', uploaded.materialId)
  const rawPath = join(directory, 'source')
  const pagePath = `${materialPath}/revisions/1/pages/1`
  const previewPath = `${pagePath}/preview`
  assert.equal(Date.parse(uploaded.expiresAt) - Date.parse(uploaded.createdAt), 7 * dayMs)

  await access(rawPath)
  await expectStatus(await f.request(`${materialPath}/source`, owner), 404)
  await expectStatus(await f.request(`/materials/${uploaded.materialId}/source`, owner), 404)
  release()
  await f.ready(uploaded.materialId, owner)

  const one = await f.openGuide(uploaded.materialId, owner)
  const two = await f.openGuide(uploaded.materialId, owner)
  const unaffected = await f.openGuide((await f.ready((await f.upload(other)).materialId, other)).materialId, other)
  let progressed = two.session
  for (const [operation, data] of [
    ['turns', { text: 'The class checked the seedlings.' }],
    ['end', {}],
    ['reflection', { questionIndex: 0, answer: 'I read the second sentence twice.' }],
  ] as const) {
    const updated = await f.request(`${two.path}/${operation}`, owner, 'POST', {
      ...data, requestId: randomUUID(), expectedVersion: progressed.version,
    })
    assert.equal(updated.status, 200)
    progressed = (await updated.json() as SessionResponse).session
  }
  await access(one.file)
  const transcript = await readFile(two.file, 'utf8')
  assert.match(transcript, /The class checked the seedlings\./)
  assert.match(transcript, /I read the second sentence twice\./)
  await expectMissing(rawPath)
  await expectStatus(await f.request(previewPath, owner), 200)
  await expectStatus(await f.request(previewPath, other), 404)
  await expectStatus(await f.request(materialPath, other, 'DELETE'), 404)

  await expectStatus(await f.request(materialPath, owner, 'DELETE'), 200)
  await expectStatus(await f.request(materialPath, owner, 'DELETE'), 200)
  await expectUnavailable(f, owner, one)
  await expectStatus(await f.request(two.path, owner), 404)
  await expectStatus(await f.request(`${sessions}?requestId=${two.input.requestId}`, owner), 404)
  await expectMissing(one.file)
  await expectMissing(two.file)
  assert.deepEqual(await readdir(directory), ['record.json'])
  const tombstone = JSON.parse(await readFile(join(directory, 'record.json'), 'utf8'))
  assert.equal(tombstone.status, 'deleted')
  assert.deepEqual(tombstone.pages, [])
  assert.equal(JSON.stringify(tombstone).includes('seedlings'), false)
  await expectStatus(await f.request(unaffected.path, other), 200)
  await access(unaffected.file)
})

test('材料抵达到期时刻即不可访问，下一次后台清理移除材料和关联会话', async t => {
  const cutoffMs = 30_000
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: new Date('2026-12-13T00:00:00Z') })
  // The shortened retention exercises the configured expiration path and the real one-minute sweep.
  const f = await fixture(t, { materialRetentionDays: cutoffMs / dayMs })
  const owner = await f.visitor()
  const uploaded = await f.upload(owner)
  await f.ready(uploaded.materialId, owner)
  const guide = await f.openGuide(uploaded.materialId, owner)
  const directory = join(f.dataDir, 'materials', uploaded.materialId)
  const preview = join(directory, 'pages', '1.png')
  assert.equal(Date.parse(uploaded.expiresAt) - Date.parse(uploaded.createdAt), cutoffMs)

  t.mock.timers.tick(cutoffMs - 1)
  await expectStatus(await f.request(guide.path, owner), 200)
  await expectStatus(await f.request(`${materials}/${uploaded.materialId}/revisions/1/pages/1/preview`, owner), 200)
  t.mock.timers.tick(1)
  assert.equal(Date.now(), Date.parse(uploaded.expiresAt))
  await expectUnavailable(f, owner, guide)
  await access(preview)
  await access(guide.file)

  t.mock.timers.tick(minuteMs - cutoffMs)
  for (let attempt = 0; attempt < 50; attempt++) {
    const present = await readdir(join(f.dataDir, 'sessions'))
    if (!present.includes(`${guide.session.sessionId}.json`)) break
    await delay(25)
  }
  await expectMissing(directory)
  await expectMissing(guide.file)
  await expectUnavailable(f, owner, guide)
  await f.restart()
  await expectUnavailable(f, owner, guide)
})
