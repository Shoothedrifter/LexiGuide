import { test } from 'node:test'
import assert from 'node:assert/strict'
import { syncSessionResponse } from '../src/lib/session-sync.ts'
import { memoryStorage, response } from './frontend-fixtures.ts'

test('重复完成/恢复按会话和题号同步，保留旧历史且不追加重复项', () => {
  const res = response()
  res.session.phase = 'done'
  res.session.reflections = [{ questionIndex: 0, question: 'What worked?', answer: 'Listening' }]
  res.record = { sessionId: res.session.sessionId, studentId: 'stu-test', date: '2026-12-11', goalType: 'reading', goalText: 'goal', duration: 7, confidenceBefore: 3, confidenceAfter: 4, difficulty: 'harder', completed: true }
  const storage = memoryStorage()
  storage.setItem('lexiguide.reflections', JSON.stringify([{ reflectionId: 'legacy', sessionId: 'older', question: 'Q', response: 'old' }]))
  assert.equal(syncSessionResponse(res, 'stu-test', storage), true)
  syncSessionResponse(res, 'stu-test', storage)
  const sessions = JSON.parse(storage.getItem('lexiguide.sessions')!)
  assert.equal(sessions.length, 1)
  assert.equal(sessions[0].duration, 7)
  assert.equal(sessions[0].difficulty, 'harder')
  assert.equal(JSON.parse(storage.getItem('lexiguide.reflections')!).length, 2)
  assert.equal(storage.getItem('lexiguide.messages'), null)
})
test('无档案或其他档案会话不误绑本机当前档案', () => {
  const storage = memoryStorage()
  const res = response()
  res.session.studentRef = null
  assert.equal(syncSessionResponse(res, 'stu-test', storage), false)
  res.session.studentRef = 'someone-else'
  assert.equal(syncSessionResponse(res, 'stu-test', storage), false)
  assert.equal(storage.values.size, 0)
})
test('存储失败和损坏的历史显式失败，恢复指针不由同步层清除', () => {
  const storage = memoryStorage()
  storage.setItem('lexiguide.activeSession', response().session.sessionId)
  assert.throws(() => syncSessionResponse(response(), 'stu-test', { ...storage, setItem: () => { throw new Error('quota') } }), /quota/)
  assert.ok(storage.getItem('lexiguide.activeSession'))
  storage.setItem('lexiguide.reflections', '{broken')
  assert.throws(() => syncSessionResponse(response(), 'stu-test', storage))
})

test('材料会话只同步进度摘要，目标和反思原话留在服务端快照', () => {
  const value = response()
  value.session.learningSource = {
    kind: 'material', materialId: '33333333-3333-4333-8333-333333333333', revision: 1, pageNumber: 1, segmentIds: ['p1-s1'],
  }
  value.session.reflections = [{ questionIndex: 0, question: 'What worked?', answer: 'private reflection' }]
  value.record = { sessionId: value.session.sessionId, studentId: 'stu-test', date: '2026-12-11', goalType: 'reading', goalText: 'private goal', duration: 4, confidenceBefore: 3, confidenceAfter: 4, difficulty: 'standard', completed: true }
  const storage = memoryStorage()
  storage.setItem('lexiguide.reflections', '[{"sessionId":"older","response":"built-in activity"}]')
  assert.equal(syncSessionResponse(value, 'stu-test', storage), true)
  assert.equal(storage.getItem('lexiguide.reflections'), '[{"sessionId":"older","response":"built-in activity"}]')
  const summary = storage.getItem('lexiguide.sessions')!
  assert.match(summary, /Guided reading/)
  assert.doesNotMatch(summary, /private|materialId/)
})
