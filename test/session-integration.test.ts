import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FileSessionStore } from '../server/store/file-store.ts'
import { SessionService } from '../server/session/service.ts'
import type { Tutor } from '../server/session/service.ts'
import { createTutor } from '../server/tutor/run.ts'
import { startApp } from '../server/app.ts'
import { clientHeaders } from '../shared/client-headers.ts'
import type { SessionResponse } from '../shared/contracts.ts'

const createInput = () => ({ requestId: randomUUID(), goalType: 'reading', goalText: 'Understand the story', taskId: 'reading-01', confidenceBefore: 3, studentRef: 'stu-integration' })
async function fixture(t: any, maxTurns = 60) {
  const dir = await mkdtemp(join(tmpdir(), 'lexiguide-integration-'))
  let clock = Date.parse('2026-12-11T00:00:00.000Z')
  const baseTutor = await createTutor({ now: () => clock })
  let calls = 0
  let hold: Promise<void> | undefined
  let started: (() => void) | undefined
  const tutor: Tutor = async input => { calls++; if (hold) { started?.(); await hold }; return baseTutor(input) }
  const store = new FileSessionStore(dir, { now: () => clock })
  await store.initialize()
  const start = async (rows = store) => startApp({ service: new SessionService({ store: rows, tutor, now: () => clock, maxTurns }), now: () => clock, limits: { global: 1000, ip: 1000, create: 100, session: 100 } })
  let app = await start()
  t.after(async () => { await app.close(); await rm(dir, { recursive: true, force: true }) })
  const request = async (path: string, method = 'GET', body?: unknown) => {
    const response = await fetch(`${app.url}${path}`, { method, headers: clientHeaders(body !== undefined), ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
    return { status: response.status, body: await response.json() as any }
  }
  return {
    dir, store, request, calls: () => calls,
    advance: (ms: number) => { clock += ms },
    restart: async () => { await app.close(); const rows = new FileSessionStore(dir, { now: () => clock }); await rows.initialize(); app = await start(rows) },
    holdNext: () => { let release!: () => void; hold = new Promise<void>(resolve => { release = resolve }); const entered = new Promise<void>(resolve => { started = resolve }); return { entered, release: () => { hold = undefined; release() } } },
  }
}
async function complete(f: Awaited<ReturnType<typeof fixture>>) {
  const input = createInput()
  let r = (await f.request('/api/sessions', 'POST', input)).body as SessionResponse
  const id = r.session.sessionId
  const send = async (operation: string, fields: object = {}) => {
    const body = { requestId: randomUUID(), expectedVersion: r.session.version, ...fields }
    const result = await f.request(`/api/sessions/${id}/${operation}`, 'POST', body)
    assert.equal(result.status, 200)
    r = result.body
    return body
  }
  await send('turns', { text: 'Leo found a park' })
  await send('turns', { action: 'dont-understand' })
  assert.equal(r.session.difficulty, 'simpler')
  f.advance(120000)
  await send('end')
  f.advance(600000)
  for (let questionIndex = 0; questionIndex < 3; questionIndex++) await send('reflection', { questionIndex, answer: questionIndex === 1 ? '' : `Answer ${questionIndex}` })
  assert.equal(r.session.phase, 'reflection')
  const finish = await send('finish', { confidenceAfter: 5 })
  return { id, input, r, finish }
}

test('真实HTTP+文件+模板导师完成闭环，刷新/重启恢复同一record和幂等回执', async t => {
  const f = await fixture(t)
  const { id, input, r, finish } = await complete(f)
  assert.equal(r.session.phase, 'done')
  assert.equal(r.record?.duration, 2)
  assert.equal(r.record?.difficulty, 'simpler')
  assert.equal(r.record?.confidenceAfter, 5)
  assert.equal(r.session.reflections.length, 3)
  assert.equal(r.session.turns.length, 5)
  assert.equal(f.calls(), 3)
  assert.ok(r.requestStatus)
  const persisted = await f.store.get(id)
  assert.ok(persisted)
  assert.equal(persisted.receipts.length, 8)
  await f.restart()
  const restored = await f.request(`/api/sessions/${id}?requestId=${finish.requestId}`)
  assert.deepEqual(restored.body.record, r.record)
  assert.equal(restored.body.requestStatus.committedVersion, r.session.version)
  const replay = await f.request(`/api/sessions/${id}/finish`, 'POST', finish)
  assert.deepEqual(replay.body, r)
  const createdAgain = await f.request('/api/sessions', 'POST', input)
  assert.equal(createdAgain.body.session.sessionId, id)
  assert.equal(createdAgain.body.session.version, r.session.version)
  assert.equal(createdAgain.body.requestStatus.committedVersion, 1)
  assert.equal(f.calls(), 3)
  assert.equal((await f.request(`/api/sessions/${id}/finish`, 'POST', { ...finish, requestId: randomUUID() })).status, 409)
  for (const key of ['guardLog','receipts','streak','record','creationPayloadHash']) assert.equal(key in restored.body.session, false)
  assert.equal((await f.request(`/api/sessions/${id}?requestId=${randomUUID()}`)).body.requestStatus, null)
})

test('并发和响应丢失重放不生成第二轮；过期版本、变更载荷和反思题号冲突明确拒绝', async t => {
  const f = await fixture(t)
  const first = await f.request('/api/sessions', 'POST', createInput())
  const id = first.body.session.sessionId
  const op = { requestId: randomUUID(), expectedVersion: 1, text: 'A park' }
  const gate = f.holdNext()
  const pending = f.request(`/api/sessions/${id}/turns`, 'POST', op)
  await gate.entered
  const collision = await f.request(`/api/sessions/${id}/turns`, 'POST', op)
  assert.equal(collision.status, 409); assert.equal(collision.body.error.code, 'SESSION_BUSY')
  const during = await f.request(`/api/sessions/${id}`)
  assert.equal(during.body.session.version, 1); assert.equal(during.body.session.turns.length, 1)
  gate.release()
  const committed = await pending
  assert.equal(committed.status, 200)
  assert.deepEqual((await f.request(`/api/sessions/${id}/turns`, 'POST', op)).body, committed.body)
  assert.equal(f.calls(), 2)
  assert.equal((await f.request(`/api/sessions/${id}/turns`, 'POST', { ...op, text: 'changed' })).body.error.code, 'IDEMPOTENCY_CONFLICT')
  const conflict = await f.request(`/api/sessions/${id}/end`, 'POST', { requestId: randomUUID(), expectedVersion: 1 })
  assert.equal(conflict.body.error.code, 'VERSION_CONFLICT'); assert.equal(conflict.body.currentVersion, 2)
  const ended = await f.request(`/api/sessions/${id}/end`, 'POST', { requestId: randomUUID(), expectedVersion: 2 })
  const wrong = await f.request(`/api/sessions/${id}/reflection`, 'POST', { requestId: randomUUID(), expectedVersion: ended.body.session.version, questionIndex: 1, answer: 'Skipped first' })
  assert.equal(wrong.body.error.code, 'REFLECTION_INDEX_CONFLICT')
})

test('轮次上限自动转反思，提示计轮次；删除与重删清除持久化会话', async t => {
  const f = await fixture(t, 1)
  const first = await f.request('/api/sessions', 'POST', createInput())
  const id = first.body.session.sessionId
  const reply = await f.request(`/api/sessions/${id}/turns`, 'POST', { requestId: randomUUID(), expectedVersion: 1, action: 'dont-understand' })
  assert.equal(reply.body.session.phase, 'reflection')
  assert.equal((await f.request(`/api/sessions/${id}`, 'DELETE')).status, 200)
  assert.equal((await f.request(`/api/sessions/${id}`, 'DELETE')).status, 200)
  assert.equal((await f.request(`/api/sessions/${id}`)).status, 404)
})

test('已完成record损坏时拒绝重建索引，不能把损坏结果同步回仪表盘', async t => {
  const f = await fixture(t)
  const { id } = await complete(f)
  const path = join(f.dir, 'sessions', `${id}.json`)
  const data = JSON.parse(await readFile(path, 'utf8'))
  data.record.confidenceAfter = 99
  await writeFile(path, JSON.stringify(data))
  await assert.rejects(new FileSessionStore(f.dir).initialize(), /记录|格式/)
})
