import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { SessionService } from '../server/session/service.ts'
import type { TutorOutput } from '../server/session/service.ts'
import type { SessionState } from '../shared/contracts.ts'

class MemoryStore {
  rows = new Map<string, SessionState>()
  locks = new Set<string>()
  fail = false
  async get(id: string) { return structuredClone(this.rows.get(id) ?? null) }
  async findByCreationRequestId(id: string) { return structuredClone([...this.rows.values()].find(s => s.creationRequestId === id) ?? null) }
  async save(s: SessionState) { if (this.fail) throw Error('磁盘失败'); this.rows.set(s.sessionId, structuredClone(s)) }
  async delete(id: string) { this.rows.delete(id) }
  async withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    if (this.locks.has(key)) throw Object.assign(Error('忙碌'), { status: 409, code: 'SESSION_BUSY' })
    this.locks.add(key)
    try { return await fn() } finally { this.locks.delete(key) }
  }
}
const input = () => ({ requestId: randomUUID(), goalType: 'reading' as const, goalText: 'Understand the story', taskId: 'reading-01', confidenceBefore: 3, studentRef: 'stu-test' })
function fixture() {
  const store = new MemoryStore()
  let calls = 0
  let clock = Date.parse('2026-12-11T00:00:00Z')
  const tutor = async (): Promise<TutorOutput> => { calls++; return { text: 'What clues can you find?', assessment: 'correct', source: 'model', guard: { at: new Date(clock).toISOString(), source: 'model', reasons: [] } } }
  const service = new SessionService({ store, tutor, now: () => clock, sessionCapMinutes: 20, maxTurns: 60 })
  return { store, service, tutor, calls: () => calls, advance: (ms: number) => { clock += ms } }
}
test('创建与重放只有一次开场，同键异参数拒绝', async () => {
  const f = fixture(), body = input()
  const first = await f.service.create(body)
  assert.equal(first.session.version, 1)
  assert.equal(first.session.turns.length, 1)
  assert.deepEqual(await f.service.create(body), first)
  assert.equal(f.calls(), 1)
  await assert.rejects(f.service.create({ ...body, goalText: 'Other goal' }), { code: 'IDEMPOTENCY_CONFLICT' })
})
test('已提交回执优先于版本检查，旧输入不会重复计分', async () => {
  const f = fixture(), first = await f.service.create(input()), id = first.session.sessionId
  const op = { operation: 'turns' as const, input: { requestId: randomUUID(), expectedVersion: 1, text: 'Leo found a park' } }
  const next = await f.service.execute(id, op)
  assert.equal(next.session.version, 2)
  assert.equal(next.session.turns.length, 3)
  assert.deepEqual(await f.service.execute(id, op), next)
  assert.equal(f.calls(), 2)
  await assert.rejects(f.service.execute(id, { ...op, input: { ...op.input, text: 'changed' } }), { code: 'IDEMPOTENCY_CONFLICT' })
  await assert.rejects(f.service.execute(id, { operation: 'end', input: { requestId: randomUUID(), expectedVersion: 1 } }), { code: 'VERSION_CONFLICT' })
  const status = (await f.service.get(id, op.input.requestId)).requestStatus
  assert.ok(status)
  assert.equal(status.committedVersion, 2)
})
test('完整会话固化时长与难度，finish丢响应可GET恢复', async () => {
  const f = fixture(); let r = await f.service.create(input()); const id = r.session.sessionId
  for (let i = 0; i < 3; i++) r = await f.service.execute(id, { operation: 'turns', input: { requestId: randomUUID(), expectedVersion: r.session.version, text: 'Leo found a park' } })
  assert.equal(r.session.difficulty, 'harder')
  f.advance(120000)
  r = await f.service.execute(id, { operation: 'end', input: { requestId: randomUUID(), expectedVersion: r.session.version } })
  f.advance(600000)
  for (let questionIndex = 0; questionIndex < 3; questionIndex++) r = await f.service.execute(id, { operation: 'reflection', input: { requestId: randomUUID(), expectedVersion: r.session.version, questionIndex, answer: '' } })
  const op = { operation: 'finish' as const, input: { requestId: randomUUID(), expectedVersion: r.session.version, confidenceAfter: 5 } }
  r = await f.service.execute(id, op)
  assert.ok(r.record)
  assert.equal(r.record.duration, 2)
  assert.equal(r.record.difficulty, 'harder')
  assert.equal(r.record.confidenceAfter, 5)
  assert.deepEqual((await f.service.get(id)).record, r.record)
  assert.deepEqual(await f.service.execute(id, op), r)
  await assert.rejects(f.service.execute(id, { ...op, input: { ...op.input, requestId: randomUUID() } }), { code: 'INVALID_PHASE' })
  assert.equal('guardLog' in r.session, false)
  assert.equal('receipts' in r.session, false)
})
test('保存失败和提交前取消均不暴露半轮', async () => {
  const f = fixture(), r = await f.service.create(input()), id = r.session.sessionId
  f.store.fail = true
  await assert.rejects(f.service.execute(id, { operation: 'turns', input: { requestId: randomUUID(), expectedVersion: 1, text: 'A park' } }))
  assert.equal((await f.service.get(id)).session.version, 1)
  f.store.fail = false
  const abort = new AbortController(); abort.abort()
  await assert.rejects(f.service.execute(id, { operation: 'turns', input: { requestId: randomUUID(), expectedVersion: 1, text: 'A park' } }, abort.signal))
  assert.equal((await f.service.get(id)).session.turns.length, 1)
})
test('提交日志包含预算和护栏元数据，不记录学生原话', async () => {
  const f = fixture(), logs: Record<string, unknown>[] = []
  const service = new SessionService({ store: f.store, tutor: f.tutor, log: item => logs.push(item) })
  await service.create(input())
  assert.ok(typeof logs[0].elapsedMs === 'number')
  assert.ok(logs[0].guard)
  assert.equal(JSON.stringify(logs).includes('Understand the story'), false)
})
