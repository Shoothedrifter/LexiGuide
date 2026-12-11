import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FALLBACKS, chooseFallback } from '../server/tutor/fallbacks.ts'
import { validateMessage } from '../server/tutor/validate.ts'

test('四种任务三种难度均有至少两条格式合规、无连续重复模板', () => {
  for (const type of ['reading', 'writing', 'vocabulary', 'speaking']) for (const level of ['standard', 'harder', 'simpler']) {
    const pool = (FALLBACKS as any)[type]?.[level]
    assert.ok(pool?.length >= 2, `${type}/${level}`)
    for (const text of pool) assert.equal(validateMessage(text).ok, true, text)
    const first = chooseFallback(type, level, undefined, 0)
    const second = chooseFallback(type, level, first, 0)
    assert.notEqual(first, second)
    assert.equal(chooseFallback(type, level, first, 0), second)
  }
})
