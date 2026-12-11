import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ModelBudget } from '../server/model/budget.ts'

test('所有调用共用单调时间与6次尝试上限', () => {
  let clock = 0
  const budget = new ModelBudget({ timeoutMs: 28000, now: () => clock })
  assert.equal(budget.remaining(), 28000)
  clock = 27000; assert.equal(budget.remaining(), 1000)
  for (let i = 0; i < 6; i++) budget.acquireAttempt()
  assert.throws(() => budget.acquireAttempt(), /预算/)
  assert.equal(budget.attempts, 6)
  clock = 28000; assert.throws(() => budget.acquireAttempt(), /预算/)
})
test('传输重试整轮只允许一次', () => {
  const budget = new ModelBudget()
  assert.equal(budget.acquireRetry(), true)
  assert.equal(budget.acquireRetry(), false)
})
