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
