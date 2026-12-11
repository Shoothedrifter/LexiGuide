import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ACTIVE_KEY, PENDING_KEY, loadPending, savePending, recoverPending, saveActive, loadActive, clearPending } from '../src/lib/pending-request.ts'
import { memoryStorage, response } from './frontend-fixtures.ts'

const pending = { requestId: '22222222-2222-4222-8222-222222222222', studentRef: 'stu-test', sessionId: response().session.sessionId, path: `/api/sessions/${response().session.sessionId}/turns`, body: { requestId: '22222222-2222-4222-8222-222222222222', expectedVersion: 1, text: 'A new city' } }
test('待确认请求包含原键和参数，只有明确确认后才清除', () => {
  const storage = memoryStorage()
  savePending(storage, pending)
  assert.deepEqual(loadPending(storage), pending)
  saveActive(storage, pending.sessionId)
  assert.equal(loadActive(storage), pending.sessionId)
  assert.ok(storage.getItem(PENDING_KEY))
  clearPending(storage)
  assert.equal(storage.getItem(PENDING_KEY), null)
  assert.ok(storage.getItem(ACTIVE_KEY))
})
test('已提交请求只读取回执，不重复POST或更换请求键', async () => {
  const calls: string[] = []
  const result = await recoverPending(pending, async (path) => { calls.push(path); return { ...response(), requestStatus: { requestId: pending.requestId, committedVersion: 2 } } })
  assert.equal(result.requestStatus?.committedVersion, 2)
  assert.deepEqual(calls, [`/api/sessions/${pending.sessionId}?requestId=${pending.requestId}`])
})
test('未提交请求用原参数重放；创建没有sessionId也使用原键', async () => {
  const calls: Array<[string, unknown]> = []
  await recoverPending(pending, async (path, options) => { calls.push([path, options]); return { ...response(), requestStatus: null } })
  assert.deepEqual(calls[1], [pending.path, { method: 'POST', body: pending.body }])
  calls.length = 0
  await recoverPending({ ...pending, sessionId: undefined, path: '/api/sessions' }, async (path, options) => { calls.push([path, options]); return response() })
  assert.equal(calls.length, 1)
  assert.equal((calls[0][1] as any).body.requestId, pending.requestId)
})
test('本地持久化失败明确抛出，不伪报恢复信息已保存', () => {
  assert.throws(() => savePending({ ...memoryStorage(), setItem: () => { throw new Error('quota') } }, pending), /quota/)
})
