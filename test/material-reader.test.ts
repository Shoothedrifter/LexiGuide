import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CLIENT_HEADER } from '../shared/client-headers.ts'
import type { MaterialPage, MaterialStatusResponse } from '../shared/materials.ts'
import { createMaterialApi, MaterialRequestError } from '../src/lib/material-api.ts'
import { clearReaderPosition, loadReaderPosition, MATERIAL_SPEECH_LIMIT, READER_POSITION_KEY, saveReaderPosition, splitSentences, splitSpeech } from '../src/lib/material-reader.ts'
import type { ReaderStorage } from '../src/lib/material-reader.ts'

const materialId = '7812393c-889e-4c8d-a480-ebb6693f76ed'
const position = { materialId, revision: 1, pageNumber: 2, segmentId: 'p2-s1', sentenceIndex: 0 }

test('材料阅读位置只持久化坐标，忽略损坏数据与不可用存储', () => {
  const values = new Map<string, string>()
  const storage: ReaderStorage = {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
    removeItem: key => { values.delete(key) },
  }
  assert.equal(loadReaderPosition(storage), null)
  const enriched = { ...position, text: 'private worksheet text', file: 'private.pdf' }
  assert.equal(saveReaderPosition(storage, enriched), true)
  assert.deepEqual(loadReaderPosition(storage), position)
  assert.deepEqual(JSON.parse(values.get(READER_POSITION_KEY) ?? ''), position)
  assert.equal(saveReaderPosition(storage, { ...position, pageNumber: 0 }), false)
  assert.equal(clearReaderPosition(storage), true)
  assert.equal(loadReaderPosition(storage), null)
  values.set(READER_POSITION_KEY, '{broken')
  assert.equal(loadReaderPosition(storage), null)
  const unavailable = () => { throw new Error('storage unavailable') }
  const blocked = { getItem: unavailable, setItem: unavailable, removeItem: unavailable }
  assert.equal(loadReaderPosition(blocked), null)
  assert.equal(saveReaderPosition(blocked, position), false)
  assert.equal(clearReaderPosition(blocked), false)
})

test('按语言切句，保留问号、否定词和常见称谓', () => {
  assert.deepEqual(splitSentences('   '), [])
  assert.deepEqual(splitSentences('Dr. Chen uses two examples. Do not skip the evidence. Why?'), [
    'Dr. Chen uses two examples.', 'Do not skip the evidence.', 'Why?',
  ])
  assert.deepEqual(splitSentences('這是第一句。為什麼？', 'zh-Hant'), ['這是第一句。', '為什麼？'])
})

test('每个朗读请求在服务端长度限制内且不会拆开 Unicode 代理对', () => {
  assert.deepEqual(splitSpeech(' A   brief\n sentence. '), ['A brief sentence.'])
  const words = 'Students can compare two pieces of evidence. '.repeat(80).trim()
  const chunks = splitSpeech(words)
  assert.ok(chunks.length > 1)
  assert.ok(chunks.every(chunk => chunk.length <= MATERIAL_SPEECH_LIMIT))
  assert.equal(chunks.join(' '), words)
  const unicode = 'a'.repeat(499) + '𝄞'.repeat(300)
  const unicodeChunks = splitSpeech(unicode)
  assert.ok(unicodeChunks.every(chunk => chunk.length <= MATERIAL_SPEECH_LIMIT && !/[\uD800-\uDFFF]/u.test(chunk)))
  assert.equal(unicodeChunks.join(''), unicode)
})

const pages = [
  { pageNumber: 1, status: 'ready', hasPreview: true },
  { pageNumber: 2, status: 'ready', hasPreview: true },
] as const
const ready: MaterialStatusResponse = {
  materialId, revision: 1, kind: 'pdf', status: 'ready', pageCount: 2, pages: [...pages], createdAt: '2026-12-13', expiresAt: '2026-12-20',
}
const page: MaterialPage = { ...pages[1], materialId, revision: 1, segments: [] }

test('材料客户端先建立访客身份，再用稳定请求编号上传文件并读取受授权资源', async () => {
  const requests: Array<{ path: string; init: RequestInit }> = []
  const responses = [
    Response.json({ ok: true }), Response.json(ready, { status: 202 }), Response.json(ready),
    Response.json(page), new Response('png mock', { headers: { 'Content-Type': 'image/png' } }), Response.json({ ok: true }),
  ]
  const api = createMaterialApi(async (path, init = {}) => {
    requests.push({ path: String(path), init })
    const response = responses.shift()
    assert.ok(response)
    return response
  })
  const file = new File(['%PDF-1.7'], 'worksheet.pdf', { type: 'application/pdf' })
  const userSignal = new AbortController()
  assert.deepEqual(await api.upload(file, 'same-request-id', userSignal.signal), ready)
  assert.deepEqual(await api.status(materialId), ready)
  assert.deepEqual(await api.page(materialId, 1, 2), page)
  assert.equal((await api.preview(materialId, 1, 2)).type, 'image/png')
  await api.remove(materialId)
  assert.deepEqual(requests.map(({ path, init }) => [init.method, path]), [
    ['POST', '/api/materials/access'],
    ['POST', '/api/materials'],
    ['GET', `/api/materials/${materialId}`],
    ['GET', `/api/materials/${materialId}/revisions/1/pages/2`],
    ['GET', `/api/materials/${materialId}/revisions/1/pages/2/preview`],
    ['DELETE', `/api/materials/${materialId}`],
  ])
  const upload = requests[1].init
  assert.ok(upload.body instanceof FormData)
  assert.equal(upload.body.get('requestId'), 'same-request-id')
  assert.equal(upload.body.get('file'), file)
  for (const { init } of requests) {
    const headers = new Headers(init.headers)
    assert.equal(headers.get(CLIENT_HEADER), 'web')
    assert.equal(headers.get('Content-Type'), null)
    assert.equal(init.credentials, 'same-origin')
  }
  userSignal.abort()
  assert.equal(upload.signal?.aborted, true)
})

test('材料客户端区分失效材料并拒绝错页响应', async () => {
  const unavailable = createMaterialApi(async () => Response.json({ error: { code: 'NOT_FOUND' } }, { status: 404 }))
  await assert.rejects(unavailable.status(materialId), (error: unknown) =>
    error instanceof MaterialRequestError && error.status === 404 && error.code === 'NOT_FOUND')
  const wrongPage = createMaterialApi(async () => Response.json(page))
  await assert.rejects(wrongPage.page(materialId, 1, 1), /Invalid material page/)
})
