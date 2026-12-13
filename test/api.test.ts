import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createApi } from '../src/lib/api.ts'
import { response } from './frontend-fixtures.ts'

test('会话客户端统一补业务头并保留原请求体', async () => {
  let captured: RequestInit | undefined
  const api = createApi({ fetch: async (_url, init) => { captured = init; return Response.json({ ...response(), requestStatus: { requestId: 'key', committedVersion: 1 } }) } })
  assert.equal((await api('/api/sessions', { method: 'POST', body: { requestId: 'key' } })).session.version, 1)
  assert.equal(new Headers(captured?.headers).get('X-LexiGuide-Client'), 'web')
  assert.equal(captured?.body, '{"requestId":"key"}')
})
test('409 保留错误代码与当前版本，不伪造新快照', async () => {
  const api = createApi({ fetch: async () => Response.json({ error: { code: 'VERSION_CONFLICT', message: 'version' }, currentVersion: 4 }, { status: 409 }) })
  await assert.rejects(api('/api/sessions/id'), (err: any) => err.code === 'VERSION_CONFLICT' && err.status === 409 && err.currentVersion === 4)
})
test('无效或未完成的完成响应不能作为快照展示', async () => {
  const api = createApi({ fetch: async () => Response.json({ session: { ...response().session, phase: 'done' } }) })
  await assert.rejects(api('/api/sessions/id'), /response/i)
})
test('默认45秒超时会撤销请求并明确失败', async () => {
  let elapsed = 0
  let expire = () => {}
  let cancelled = false
  let signal: AbortSignal | undefined
  const api = createApi({ schedule: (callback, ms) => { elapsed = ms; expire = callback; return () => { cancelled = true } }, fetch: async (_url, init) => { signal = init?.signal ?? undefined; return new Promise((_resolve, reject) => { signal?.addEventListener('abort', () => reject(signal?.reason)) }) } })
  const operation = api('/api/sessions/id')
  expire()
  await assert.rejects(operation, /timed out/i)
  assert.equal(elapsed, 45000)
  assert.equal(signal?.aborted, true)
  assert.equal(cancelled, true)
})
test('POST 必须确认原请求键，错误回执不能清除待确认写请求', async () => {
  const api = createApi({ fetch: async () => Response.json({ ...response(), requestStatus: { requestId: 'other', committedVersion: 1 } }) })
  await assert.rejects(api('/api/sessions', { method: 'POST', body: { requestId: 'original' } }), /response/i)
})
test('完成记录不能归属于快照以外的档案', async () => {
  const value = response()
  value.session.phase = 'done'
  value.record = { sessionId: value.session.sessionId, studentId: 'other', date: '2026-12-11', goalType: 'reading', goalText: 'goal', duration: 3, confidenceBefore: 3, confidenceAfter: 4, difficulty: 'standard', completed: true }
  const api = createApi({ fetch: async () => Response.json(value) })
  await assert.rejects(api('/api/sessions/id'), /response/i)
})

test('材料快照只接收可解析且指向所选段落的出处', async () => {
  const result = response()
  const materialId = '33333333-3333-4333-8333-333333333333'
  result.session.taskId = 'material-reading'
  result.session.learningSource = { kind: 'material', materialId, revision: 1, pageNumber: 1, segmentIds: ['p1-s1'] }
  result.session.turns[0].citations = [{ materialId, revision: 1, pageNumber: 1, segmentId: 'p1-s1', order: 1 }]
  const api = createApi({ fetch: async () => Response.json(result) })
  assert.equal((await api('/api/sessions/id')).session.turns[0].citations?.[0].segmentId, 'p1-s1')
  result.session.turns[0].citations[0].segmentId = 'not-selected'
  await assert.rejects(api('/api/sessions/id'), /response/i)
})
