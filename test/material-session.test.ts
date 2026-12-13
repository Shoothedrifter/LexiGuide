import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { createRuntime } from '../server/index.ts'
import type { MaterialParser } from '../server/materials/parser.ts'
import { clientHeaders } from '../shared/client-headers.ts'
import type { MaterialSessionSource, SessionResponse } from '../shared/contracts.ts'
import type { MaterialStatusResponse } from '../shared/materials.ts'
import { REFLECTION_QUESTIONS } from '../shared/reflection.ts'
import { makeReadingPdf, printedPages } from './material-pdf-fixture.ts'

const origin = 'http://localhost:5273'
const materialsPath = '/api/materials'
const sessionsPath = '/api/sessions'

async function fixture(
  t: TestContext, materialParser?: MaterialParser,
  model: Pick<NonNullable<Parameters<typeof createRuntime>[0]>, 'apiKey' | 'upstream' | 'allowMaterialModel'> = {},
) {
  const dataDir = await mkdtemp(join(tmpdir(), 'lexiguide-material-session-'))
  const start = () => createRuntime({
    mode: 'development', host: '127.0.0.1', port: 0, dataDir, materialOrigin: origin, materialParser,
    log: () => {}, ...model,
  })
  let app = await start()
  t.after(async () => {
    try { await app.close() }
    finally { await rm(dataDir, { recursive: true, force: true }) }
  })
  async function request(path: string, options: { method?: string; owner?: string; body?: object; origin?: string } = {}) {
    const { method = 'GET', owner, body } = options
    const headers = new Headers(clientHeaders())
    if (owner) headers.set('cookie', owner)
    if (method !== 'GET') headers.set('origin', options.origin ?? origin)
    if (body && !(body instanceof FormData)) headers.set('content-type', 'application/json')
    const response = await fetch(app.url + path, {
      method, headers, body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    })
    return response
  }
  async function visitor() {
    const response = await request(`${materialsPath}/access`, { method: 'POST' })
    assert.equal(response.status, 200)
    const cookie = response.headers.get('set-cookie')
    assert.ok(cookie)
    await response.json()
    return cookie.split(';', 1)[0]
  }
  async function upload(owner: string) {
    const form = new FormData()
    form.set('requestId', randomUUID())
    form.set('file', new Blob([Uint8Array.from(makeReadingPdf())], { type: 'application/pdf' }), 'worksheet.pdf')
    const queued = await request(materialsPath, { method: 'POST', owner, body: form })
    assert.equal(queued.status, 202)
    const { materialId } = await queued.json() as MaterialStatusResponse
    for (let attempt = 0; attempt < 35; attempt++) {
      const response = await request(`${materialsPath}/${materialId}`, { owner })
      assert.equal(response.status, 200)
      const status = await response.json() as MaterialStatusResponse
      if (status.pages.length) return status
      assert.notEqual(status.status, 'failed', JSON.stringify(status))
      await delay(200)
    }
    assert.fail('PDF 未发布任何页面')
  }
  return {
    dataDir, request, visitor, upload,
    restart: async () => { await app.close(); app = await start() },
  }
}

function sourceOf(materialId: string, segmentIds = ['p1-s2']): MaterialSessionSource {
  return { kind: 'material', materialId, revision: 1, pageNumber: 1, segmentIds }
}

function guide(source: MaterialSessionSource, requestId = randomUUID(), ocrReviewed?: true) {
  return {
    source, requestId, goalType: 'reading' as const, goalText: 'Find the main idea of this passage.',
    confidenceBefore: 3, studentRef: null, ...(ocrReviewed ? { ocrReviewed } : {}),
  }
}

async function session(response: Response) {
  assert.equal(response.status, 200, response.ok ? undefined : await response.text())
  return response.json() as Promise<SessionResponse>
}

test('真实 PDF 选段进入会话，出处可定位，丢响应与重启后继续对话和反思', async t => {
  const f = await fixture(t)
  const owner = await f.visitor()
  const other = await f.visitor()
  const uploaded = await f.upload(owner)
  const source = sourceOf(uploaded.materialId)
  const input = guide(source)
  const initial = await session(await f.request(sessionsPath, { method: 'POST', owner, body: input }))
  const sessionUrl = `${sessionsPath}/${initial.session.sessionId}`
  const citation = { materialId: source.materialId, revision: 1, pageNumber: 1, segmentId: 'p1-s2', order: 2 }

  assert.deepEqual(initial.session.learningSource, source)
  assert.deepEqual(initial.session.turns[0].citations, [citation])
  assert.match(initial.session.turns[0].content, /\?$/)
  assert.equal(initial.session.source, 'fallback')
  assert.doesNotMatch(JSON.stringify(initial), /They did not water|materialOwnerId/)
  const cited = await f.request(`${materialsPath}/${citation.materialId}/revisions/${citation.revision}/pages/${citation.pageNumber}`, { owner })
  assert.equal(cited.status, 200)
  const page = await cited.json()
  assert.equal(page.segments.find(({ segmentId }: { segmentId: string }) => segmentId === citation.segmentId).text, printedPages[0][1])

  // A client that lost the creation response only knows its original requestId.
  const lookup = `${sessionsPath}?requestId=${input.requestId}`
  const recovered = await session(await f.request(lookup, { owner }))
  assert.equal(recovered.session.sessionId, initial.session.sessionId)
  assert.equal(recovered.requestStatus?.committedVersion, initial.session.version)
  assert.equal((await f.request(lookup, { owner: other })).status, 404)
  assert.equal((await f.request(sessionUrl, { owner: other })).status, 404)
  assert.equal((await f.request(sessionUrl)).status, 404)

  const answerId = randomUUID()
  const answer = { requestId: answerId, expectedVersion: recovered.session.version, text: 'They checked the seedlings.' }
  const followed = await session(await f.request(`${sessionUrl}/turns`, { method: 'POST', owner, body: answer }))
  assert.deepEqual(followed.session.turns.at(-1)?.citations, [citation])
  assert.equal(followed.session.turns.at(-2)?.citations, undefined)
  const stateFile = join(f.dataDir, 'sessions', `${initial.session.sessionId}.json`)
  const record = await readFile(stateFile, 'utf8')
  assert.match(record, /"schemaVersion":2/)
  assert.doesNotMatch(record, /They did not water|Two plants grew/)
  await f.restart()
  const refresh = await session(await f.request(`${sessionUrl}?requestId=${answerId}`, { owner }))
  assert.equal(refresh.requestStatus?.committedVersion, followed.session.version)
  assert.deepEqual(refresh.session, followed.session)

  let latest = await session(await f.request(`${sessionUrl}/end`, {
    method: 'POST', owner, body: { requestId: randomUUID(), expectedVersion: refresh.session.version },
  }))
  assert.equal(latest.session.phase, 'reflection')
  for (let questionIndex = 0; questionIndex < REFLECTION_QUESTIONS.length; questionIndex++) {
    latest = await session(await f.request(`${sessionUrl}/reflection`, {
      method: 'POST', owner, body: {
        requestId: randomUUID(), expectedVersion: latest.session.version, questionIndex, answer: `Reflection ${questionIndex + 1}`,
      },
    }))
    if (questionIndex === 0) {
      const restored = await session(await f.request(sessionUrl, { owner }))
      assert.equal(restored.session.phase, 'reflection')
      assert.equal(restored.session.reflections.length, 1)
      assert.equal(restored.session.reflections[0].answer, 'Reflection 1')
      assert.deepEqual(restored.session.learningSource, source)
    }
  }
  latest = await session(await f.request(`${sessionUrl}/finish`, {
    method: 'POST', owner, body: { requestId: randomUUID(), expectedVersion: latest.session.version, confidenceAfter: 4 },
  }))
  assert.equal(latest.session.phase, 'done')
  assert.equal(latest.session.confidenceAfter, 4)
  assert.equal(latest.session.reflections.length, REFLECTION_QUESTIONS.length)

  assert.equal((await f.request(`${materialsPath}/${source.materialId}`, { method: 'DELETE', owner })).status, 200)
  assert.equal((await f.request(sessionUrl, { owner })).status, 404)
  assert.equal((await f.request(lookup, { owner })).status, 404)
  assert.equal((await f.request(sessionsPath, { method: 'POST', owner, body: input })).status, 404)
})

test('材料会话拒绝越权、跨站、弱 OCR 和不相邻选段，OCR 确认后可练习', async t => {
  const f = await fixture(t, async () => ({
    pages: [{ pageNumber: 1, status: 'needs_review', segments: [
      { segmentId: 'p1-s1', order: 1, lang: 'en', sourceMethod: 'pdf', quality: 'ready', text: 'Read the passage.' },
      { segmentId: 'p1-s2', order: 2, lang: 'en', sourceMethod: 'ocr', quality: 'ready', text: 'Do not skip question two.' },
      { segmentId: 'p1-s3', order: 3, lang: 'en', sourceMethod: 'ocr', quality: 'needs_review', text: 'Read two lmes.' },
    ] }],
  }))
  const owner = await f.visitor()
  const other = await f.visitor()
  const ownMaterial = await f.upload(owner)
  const otherMaterial = await f.upload(other)
  const source = sourceOf(ownMaterial.materialId)
  const input = guide(source)
  const create = (body: ReturnType<typeof guide>, signingOwner = owner, requestOrigin = origin) =>
    f.request(sessionsPath, { method: 'POST', body, owner: signingOwner, origin: requestOrigin })

  assert.equal((await create(input, other)).status, 404)
  assert.equal((await create(input, owner, 'http://localhost:5274')).status, 403)
  assert.equal((await create(input)).status, 400)
  assert.equal((await create(guide(sourceOf(ownMaterial.materialId, ['p1-s3']), randomUUID(), true))).status, 400)
  assert.equal((await create(guide(sourceOf(ownMaterial.materialId, ['p1-s1', 'p1-s3']), randomUUID(), true))).status, 400)
  assert.equal((await create(guide({ ...source, revision: 2 }, randomUUID(), true))).status, 404)

  const confirmed = guide(source, input.requestId, true)
  const valid = await session(await create(confirmed))
  const otherSession = await session(await create(guide(sourceOf(otherMaterial.materialId), input.requestId, true), other))
  assert.notEqual(valid.session.sessionId, otherSession.session.sessionId)
  const sample = await session(await f.request(sessionsPath, { method: 'POST', body: {
    requestId: input.requestId, goalType: 'reading', goalText: 'Read the sample.',
    taskId: 'reading-01', confidenceBefore: 3, studentRef: null,
  } }))
  assert.notEqual(sample.session.sessionId, valid.session.sessionId)
  assert.equal(sample.session.learningSource, undefined)
  assert.equal(sample.session.turns[0].citations, undefined)
  assert.equal((await create({ ...confirmed, goalText: 'Different goal.' })).status, 409)
  assert.equal((await f.request(`${sessionsPath}/${valid.session.sessionId}/end`, {
    method: 'POST', owner: other, body: { requestId: randomUUID(), expectedVersion: valid.session.version },
  })).status, 404)
})

test('删除材料会拦住尚未提交的联网导师开场，模型只收到选中的原文', async t => {
  let capture!: (request: string) => void
  let release!: () => void
  const started = new Promise<string>(resolve => { capture = resolve })
  const waiting = new Promise<void>(resolve => { release = resolve })
  const mock = createServer((req, res) => {
    void (async () => {
      const chunks: Buffer[] = []
      for await (const chunk of req) chunks.push(Buffer.from(chunk))
      const request = Buffer.concat(chunks).toString()
      capture(request)
      await waiting
      if (res.destroyed) return
      const { messages } = JSON.parse(request) as { messages: Array<{ content?: string }> }
      const content = messages.some(message => message.content?.includes('"candidate"'))
        ? '{"student_answer":"unclear","leaks_answer":false,"grounded":true}'
        : 'What did the students check after lunch?'
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ choices: [{ message: { content } }] }))
    })().catch(() => res.destroy())
  })
  await new Promise<void>((resolve, reject) => {
    mock.once('error', reject)
    mock.listen(0, '127.0.0.1', resolve)
  })
  t.after(async () => {
    release()
    mock.closeAllConnections()
    await new Promise<void>(resolve => mock.close(() => resolve()))
  })
  const f = await fixture(t, undefined, {
    upstream: `http://127.0.0.1:${(mock.address() as AddressInfo).port}`, apiKey: 'mock-test-key', allowMaterialModel: true,
  })
  const owner = await f.visitor()
  const uploaded = await f.upload(owner)
  const input = guide(sourceOf(uploaded.materialId))
  const creating = f.request(sessionsPath, { method: 'POST', owner, body: input })
  try {
    const request = await Promise.race([
      started,
      creating.then(response => assert.fail(`会话提前返回 ${response.status}`)),
    ])
    assert.match(request, /They did not water the soil twice/)
    assert.doesNotMatch(request, /Two plants grew|worksheet\.pdf/)
    assert.equal((await f.request(`${materialsPath}/${uploaded.materialId}`, { method: 'DELETE', owner })).status, 200)
  } finally { release() }
  assert.equal((await creating).status, 404)
  assert.equal((await f.request(`${sessionsPath}?requestId=${input.requestId}`, { owner })).status, 404)
})
