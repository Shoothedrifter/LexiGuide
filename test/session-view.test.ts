import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sessionView, shouldAcceptSnapshot } from '../src/lib/session-view.ts'
import { response } from './frontend-fixtures.ts'

test('恢复反思第二题及三题齐后的信心屏', () => {
  const res = response()
  res.session.phase = 'reflection'
  res.session.reflections = [{ questionIndex: 0, question: 'Q1', answer: 'A' }]
  assert.equal(sessionView(res).screen, 'reflection')
  assert.equal(sessionView(res).reflectionIndex, 1)
  res.session.reflections.push({ questionIndex: 1, question: 'Q2', answer: '' }, { questionIndex: 2, question: 'Q3', answer: 'B' })
  assert.equal(sessionView(res).screen, 'done')
  res.session.phase = 'done'
  assert.equal(sessionView(res).screen, 'welcome')
})
test('晚到的旧版本和其他会话不能覆盖当前会话', () => {
  const current = { ...response().session, version: 4 }
  assert.equal(shouldAcceptSnapshot(current, response().session), false)
  assert.equal(shouldAcceptSnapshot(current, { ...current, sessionId: 'other', version: 5 }), false)
  assert.equal(shouldAcceptSnapshot(current, { ...current, version: 5 }), true)
  assert.equal(shouldAcceptSnapshot(null, response().session), true)
})
test('材料会话可从快照打开，不替换为内置阅读样例', () => {
  const result = response()
  result.session.taskId = 'material-reading'
  result.session.learningSource = {
    kind: 'material', materialId: '33333333-3333-4333-8333-333333333333', revision: 1, pageNumber: 2, segmentIds: ['p2-s1'],
  }
  assert.equal(sessionView(result).task, null)
  assert.equal(sessionView(result).screen, 'chat')
})
