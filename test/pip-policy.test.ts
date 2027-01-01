import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canTime, completedStep, pauseStats, pipAction, recentDurations, shouldPrompt } from '../src/lib/pip-policy.ts'

const pause = { eligible: true, samples: 3, medianMs: 30_000, idleMs: 60_000, now: 100_000, snoozedUntil: 0 }
test('Pip 同时严格超过 45 秒和两倍中位数才提示，至少有 3 次完成记录', () => {
  assert.equal(shouldPrompt(pause), false)
  const ready = { ...pause, idleMs: 60_001 }
  assert.equal(shouldPrompt(ready), true)
  assert.equal(shouldPrompt({ ...ready, samples: 2 }), false)
  assert.equal(shouldPrompt({ ...ready, medianMs: 10_000, idleMs: 45_000 }), false)
  assert.equal(shouldPrompt({ ...ready, medianMs: 10_000, idleMs: 45_001 }), true)
  assert.equal(shouldPrompt({ ...ready, medianMs: 0 }), false)
})

test('假时钟在选择思考 90 秒后可再次提示，禁用状态永不打扰', () => {
  const thinking = { ...pause, idleMs: 89_999, now: 189_999, snoozedUntil: 190_000 }
  assert.equal(shouldPrompt(thinking), false)
  const resumed = { ...thinking, idleMs: 90_000, now: 190_000 }
  assert.equal(shouldPrompt(resumed), true)
  assert.equal(shouldPrompt({ ...resumed, eligible: false }), false)
})

test('只用最近的有效时长计算中位数，缺测、损坏的缓存与当前停顿均不算样本', () => {
  assert.deepEqual(pauseStats([31_000, null, 28_000, 30_000, NaN, 0, -1, Infinity, '42', { idleMs: 90_000 }]),
    { samples: 3, medianMs: 30_000 })
  assert.deepEqual(pauseStats([1, 40_000, 20_000, 80_000]), { samples: 4, medianMs: 30_000 })
  assert.deepEqual(pauseStats({}), { samples: 0, medianMs: 0 })
  assert.deepEqual(recentDurations([999, 1, 2, 3, 4, 5, 6, 7, 8, 9, null]), [1, 2, 3, 4, 5, 6, 7, 8, 9])
})

test('只有前台专注作答时计时，播放、录音、转写、提交及已打开的对话框均暂停', () => {
  const active = { visible: true, focused: true, playing: false, recording: false, transcribing: false, blocked: false, dialogOpen: false }
  assert.equal(canTime(active), true)
  for (const key of Object.keys(active) as (keyof typeof active)[]) {
    assert.equal(canTime({ ...active, [key]: !active[key] }), false, key)
  }
})

const evidence = {
  stage: 'evidence' as const, checking: false, help: { level: 3 as const, independent: false, frame: true },
  hints: [], hintLimit: 4, frame: null,
}
test('选句只取许可的提示，解释根据档位及已显示内容选句框或步骤说明', () => {
  assert.equal(pipAction(evidence), 'hint')
  assert.equal(pipAction({ ...evidence, hintLimit: 0 }), null)
  assert.equal(pipAction({ ...evidence, hints: [{ en: 'Hint', zh: '提示' }], hintLimit: 1 }), null)
  const reason = { ...evidence, stage: 'reason' as const }
  assert.equal(pipAction(reason), 'frame')
  assert.equal(pipAction({ ...reason, frame: { en: 'Frame', zh: '句式' } }), 'step')
  assert.equal(pipAction({ ...reason, help: { ...reason.help, level: 2, frame: false } }), 'step')
  for (const reading of [evidence, reason]) {
    assert.equal(pipAction({ ...reading, checking: true }), null)
    assert.equal(pipAction({ ...reading, help: { ...reading.help, level: 1 } }), null)
    assert.equal(pipAction({ ...reading, help: { ...reading.help, independent: true } }), null)
  }
  assert.equal(pipAction({ ...evidence, stage: 'resolved' }), null)
  assert.equal(pipAction({ ...evidence, stage: 'done' }), null)
  assert.equal(pipAction(null), null)
})

test('只认同一道常规题的正确提交，跳过、复核、重新打开和旧响应都不能计入样本', () => {
  const before = { ...evidence, index: 0, version: 5, report: 'one' }
  const picked = { ...before, version: 6, stage: 'reason' as const, outcome: 'matched' }
  const pick = { action: 'pick' as const, version: 5 }
  assert.equal(completedStep(before, pick, picked), 'evidence')
  assert.equal(completedStep(before, pick, { ...picked, outcome: 'retry' }), null)
  assert.equal(completedStep(before, pick, { ...picked, version: 7 }), null)
  assert.equal(completedStep(before, pick, { ...picked, index: 1 }), null)
  assert.equal(completedStep(before, pick, { ...picked, report: 'other' }), null)
  assert.equal(completedStep(before, { ...pick, action: 'skip' }, picked), null)
  assert.equal(completedStep({ ...before, checking: true }, pick, picked), null)
  const submitted = { ...picked, version: 7, stage: 'resolved' as const, outcome: 'accepted' }
  const reason = { action: 'reason' as const, version: 6 }
  assert.equal(completedStep(picked, reason, submitted), 'reason')
  assert.equal(completedStep(picked, reason, { ...submitted, outcome: 'review' }), null)
  assert.equal(completedStep(picked, { ...reason, action: 'next' }, submitted), null)
  assert.equal(completedStep(picked, { ...reason, version: 5 }, submitted), null)
})
