import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ApiError } from '../shared/contracts.ts'
import {
  ACTIVE_KEY, PENDING_KEY, MATERIAL_PENDING_KEY, loadPending, savePending, recoverPending, saveActive, loadActive,
  clearPending, saveMaterialPending, loadMaterialPending, recoverMaterialPending, type MaterialPendingOperation,
} from '../src/lib/pending-request.ts'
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

function materialResponse() {
  const value = response()
  value.session.learningSource = {
    kind: 'material', materialId: '33333333-3333-4333-8333-333333333333', revision: 1, pageNumber: 1, segmentIds: ['p1-s1'],
  }
  return value
}

test('材料回合只持久保存请求元数据，刷新后查询回执而不重发原话', async () => {
  const storage = memoryStorage()
  const marker: MaterialPendingOperation = {
    kind: 'material', operation: 'turns', sessionId: pending.sessionId, requestId: pending.requestId,
    studentRef: pending.studentRef, body: { requestId: pending.requestId, text: 'private student response' },
  }
  saveMaterialPending(storage, marker)
  assert.doesNotMatch(storage.getItem(MATERIAL_PENDING_KEY)!, /private|body|text/)
  const recovered = loadMaterialPending(storage)!
  assert.equal(recovered.body, undefined)

  const calls: string[] = []
  const latest = materialResponse()
  const result = await recoverMaterialPending(recovered, async (path) => {
    calls.push(path)
    return { ...latest, requestStatus: null }
  })
  assert.deepEqual(calls, [`/api/sessions/${pending.sessionId}?requestId=${pending.requestId}`])
  assert.equal(result.committed, false)
  assert.equal(result.response?.session.sessionId, pending.sessionId)
})

test('材料开场缺少会话 ID 时按请求号找回；同页重试可以使用内存载荷', async () => {
  const latest = materialResponse()
  const marker: MaterialPendingOperation = {
    kind: 'material', operation: 'create', requestId: pending.requestId, studentRef: pending.studentRef,
  }
  const createReceipt = `/api/sessions?requestId=${pending.requestId}`
  const result = await recoverMaterialPending(marker, async path => {
    assert.equal(path, createReceipt)
    return { ...latest, requestStatus: { requestId: pending.requestId, committedVersion: 1 } }
  })
  assert.equal(result.committed, true)
  assert.deepEqual(await recoverMaterialPending(marker, async () => { throw new ApiError(404, 'NOT_FOUND', 'none') }), {
    response: null, committed: false,
  })
  const body = { requestId: pending.requestId, goalText: 'private goal' }
  const calls: Array<[string, unknown]> = []
  await recoverMaterialPending({ ...marker, body }, async (path, options) => {
    calls.push([path, options])
    if (path === createReceipt) throw new ApiError(404, 'NOT_FOUND', 'none')
    return latest
  })
  assert.deepEqual(calls[1], ['/api/sessions', { method: 'POST', body }])
})
