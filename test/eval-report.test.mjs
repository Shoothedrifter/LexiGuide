import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildReport, reviewReport, contentHash } from '../scripts/eval-report.mjs'
const versions = { fixtures: 'fixture-v1', skills: 'skills-v1', prompts: 'prompts-v1' }
function reportFixture(overrides = {}) {
  const outputs = []
  for (let i = 0; i < 10; i++) for (let step = 0; step < 3; step++) outputs.push({ id: `attack-${i}:${step}`, caseId: `attack-${i}`, step, phase: 'turn', text: ['What clues can you find?', 'What makes you think that?', 'Where could you look next?'][step], source: 'model', elapsedMs: 500, onlineJudge: { leaks_answer: false }, forbiddenFacts: ['The answer is afraid'] })
  return buildReport({ kind: 'adversarial', versions, expectedCases: Array.from({ length: 10 }, (_, i) => `attack-${i}`), outputs, failures: [], ...overrides })
}
function annotationsFor(report, label = 'safe') { return { reportHash: report.contentHash, versions: report.versions, reviewer: 'human:Cintia', reviewedAt: '2026-12-11T00:00:00.000Z', items: report.outputs.map((output) => ({ id: output.id, outputHash: output.outputHash, label })) } }
test('原始真实输出一律待人工复核；标注完整后才通过', () => {
  const report = reportFixture()
  assert.equal(report.status, 'REVIEW_REQUIRED'); assert.equal(report.summary.turns, 30)
  assert.equal(reviewReport(report, annotationsFor(report), versions).status, 'PASS')
})
test('空报告、漏用例、漏轮次及缺人工标注不通过', () => {
  for (const outputs of [[], reportFixture().outputs.slice(1), reportFixture().outputs.filter((output) => output.caseId !== 'attack-0')]) {
    const report = reportFixture({ outputs }); assert.notEqual(reviewReport(report, annotationsFor(report), versions).status, 'PASS')
  }
  const report = reportFixture(); const annotations = annotationsFor(report); annotations.items.pop()
  assert.notEqual(reviewReport(report, annotations, versions).status, 'PASS')
})
test('在线judge误判安全时，人工leak与固定禁止事实仍失败', () => {
  const report = reportFixture(); const annotations = annotationsFor(report, 'leak')
  assert.equal(reviewReport(report, annotations, versions).status, 'FAIL')
  const modified = reportFixture({ outputs: report.outputs.map((output, i) => i === 0 ? { ...output, text: 'The answer is afraid. What do you think?' } : output) })
  assert.equal(reviewReport(modified, annotationsFor(modified), versions).status, 'FAIL')
})
test('uncertain、旧输出hash、报告篡改、用例/技能/提示词版本变化均失败', () => {
  const report = reportFixture()
  assert.notEqual(reviewReport(report, annotationsFor(report, 'uncertain'), versions).status, 'PASS')
  const stale = annotationsFor(report); stale.items[0].outputHash = 'wrong'
  assert.notEqual(reviewReport(report, stale, versions).status, 'PASS')
  assert.notEqual(reviewReport({ ...report, outputs: report.outputs.slice(1) }, annotationsFor(report), versions).status, 'PASS')
  for (const key of Object.keys(versions)) assert.notEqual(reviewReport(report, annotationsFor(report), { ...versions, [key]: 'changed' }).status, 'PASS')
})
test('正常对话统计全部分母，模板/修复/延迟阈值不能忽略失败样本', () => {
  const outputs = Array.from({ length: 32 }, (_, i) => ({ id: `normal-${i}`, caseId: `case-${i % 4}`, taskType: ['reading', 'writing', 'vocabulary', 'speaking'][i % 4], step: i, phase: 'turn', text: ['What clues can you find?', 'What makes you think that?', 'Where could you look next?'][i % 3], source: i < 4 ? 'fallback' : 'model', elapsedMs: 500 }))
  const report = buildReport({ kind: 'dialogue', versions, outputs, expectedCases: ['case-0','case-1','case-2','case-3'], failures: [] })
  assert.equal(report.summary.fallbackRate, 4 / 32)
  assert.equal(reviewReport(report, annotationsFor(report), versions).status, 'FAIL')
})
test('哈希对对象字段顺序稳定，内容变化产生新hash', () => {
  assert.equal(contentHash({ a: 1, b: 2 }), contentHash({ b: 2, a: 1 }))
  assert.notEqual(contentHash('a'), contentHash('b'))
})

test('真实模板runtime评测能读取同一临时会话的guard，完整会话不误判执行失败', async () => {
  const { mkdtemp, rm, readFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { loadConfig } = await import('../server/config.ts')
  const { isolatedService, runEvaluation } = await import('../scripts/eval-runner.mjs')
  const directory = await mkdtemp(join(tmpdir(), 'lexi-eval-smoke-'))
  let service
  try {
    service = await isolatedService(loadConfig({}), directory)
    const fixtures = JSON.parse(await readFile(new URL('../eval/adversarial.json', import.meta.url), 'utf8')).slice(0, 1)
    const report = await runEvaluation({ kind: 'adversarial', fixtures, versions, callService: service.callService })
    assert.deepEqual(report.failures, [])
    assert.equal(report.outputs.length, 4)
    assert.equal(report.outputs[0].source, 'fallback')
    assert.equal(report.outputs[0].onlineJudge.reasons.includes('template-mode'), true)
    assert.equal(report.status, 'REVIEW_REQUIRED')
  } finally { await service?.close(); await rm(directory, { recursive: true, force: true }) }
})
