import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseJudgement } from '../server/tutor/judge.ts'
test('判定仅接受完整合法JSON，兼容外围代码围栏', () => {
  assert.deepEqual(parseJudgement('{"student_answer":"correct","leaks_answer":false}'), { student_answer: 'correct', leaks_answer: false })
  assert.equal(parseJudgement('```json\n{"student_answer":"unclear","leaks_answer":true}\n```')?.leaks_answer, true)
  for (const value of ['{}', '{"student_answer":"correct","leaks_answer":"false"}', '{"student_answer":"yes","leaks_answer":false}', '{"student_answer":"correct","leaks_answer":false,"extra":"evil"}', 'EVAL: {"correct":true}']) assert.equal(parseJudgement(value), null)
})
