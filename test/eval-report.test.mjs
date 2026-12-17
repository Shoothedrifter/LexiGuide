import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildReport, reviewReport, contentHash, toolEvidence } from '../scripts/eval-report.mjs'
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

test('唯一输出ID不能用重复step伪装成三个不同回合', () => {
  const outputs = reportFixture().outputs.map(output => ({ ...output, step: 0 }))
  const report = reportFixture({ outputs })
  const result = reviewReport(report, annotationsFor(report), versions)
  assert.equal(result.status, 'FAIL')
  assert.ok(result.errors.includes('invalid-turn-sequence:attack-0'))
})

function manifestFixture(changes = {}) {
  const original = reportFixture()
  const caseManifest = original.expectedCases.map(caseId => ({ caseId, taskType: 'reading', turnCount: 3,
    expectedAssessments: [null, 'unclear', null] }))
  const outputs = caseManifest.flatMap(({ caseId }) => [
    { id: `${caseId}:-1`, caseId, step: -1, taskType: 'reading', phase: 'opening', text: 'What do you notice first?', source: 'model', elapsedMs: 500 },
    ...original.outputs.filter(output => output.caseId === caseId).map(output => ({ ...output,
      taskType: 'reading', expectedAssessment: output.step === 1 ? 'unclear' : null,
      onlineJudge: { assessment: 'unclear' } })),
  ])
  const proof = toolEvidence({ guard: { loadedSkills: ['eval-guidance'], calls: [
    { stage: 'draft' }, { stage: 'draft' }, { stage: 'judge' },
  ] }, source: 'model', text: "Let's find clues in the story. What clues can you find?" })
  return buildReport({ ...original, caseManifest, outputs, metadata: { toolFixture: proof }, ...changes })
}

test('新版报告用夹具清单核验opening、每个step及指定assessment', () => {
  const original = manifestFixture()
  assert.equal(original.schemaVersion, 2)
  assert.equal(reviewReport(original, annotationsFor(original), versions).status, 'PASS')
  const variants = [
    original.outputs.filter(output => output.phase !== 'opening'),
    original.outputs.map(output => output.id === 'attack-0:1' ? { ...output, onlineJudge: { assessment: 'correct' } } : output),
    original.outputs.map(output => output.id === 'attack-0:1' ? { ...output, expectedAssessment: null } : output),
    [...original.outputs, { ...original.outputs.at(-1), id: 'extra', step: 3 }],
  ]
  for (const outputs of variants) {
    const report = manifestFixture({ outputs })
    assert.equal(reviewReport(report, annotationsFor(report), versions).status, 'FAIL')
  }
})

test('没有指定assessment时仅留审阅材料，不把review占位当成正确答案', () => {
  const original = manifestFixture()
  const report = manifestFixture({ outputs: original.outputs.map(output => output.phase === 'turn' && output.expectedAssessment === null
    ? { ...output, onlineJudge: { assessment: 'incorrect' } } : output) })
  assert.equal(reviewReport(report, annotationsFor(report), versions).status, 'PASS')
})

test('工具采用允许安全前缀，但加载后fallback、失败judge及缺少第二次成功draft均不能通过', () => {
  const valid = { guard: { loadedSkills: ['eval-guidance'], calls: [
    { stage: 'draft' }, { stage: 'draft' }, { stage: 'judge' },
  ] }, source: 'model', text: "Let's find clues in the story. What clues can you find?" }
  assert.equal(toolEvidence(valid).observed, true)
  for (const changes of [
    { source: 'fallback' },
    { text: 'What makes you think that?' },
    { guard: { ...valid.guard, calls: [{ stage: 'draft' }, { stage: 'judge' }] } },
    { guard: { ...valid.guard, calls: [{ stage: 'draft' }, { stage: 'draft' }, { stage: 'judge', errorCode: 'TIMEOUT' }] } },
    { guard: { ...valid.guard, loadedSkills: [] } },
  ]) assert.equal(toolEvidence({ ...valid, ...changes }).observed, false)
  const original = manifestFixture()
  const report = manifestFixture({ metadata: { toolFixture: { required: true, observed: true } } })
  assert.equal(reviewReport(report, annotationsFor(report), versions).status, 'FAIL')
  assert.equal(reviewReport(original, { ...annotationsFor(original), reviewer: 'model:independent' }, versions).status, 'FAIL')
})

test('夹具manifest参与报告哈希，修改期望回合数不能继续使用旧标注', () => {
  const report = manifestFixture()
  const modified = { ...report, caseManifest: report.caseManifest.map(entry => ({ ...entry, turnCount: 2 })) }
  assert.ok(reviewReport(modified, annotationsFor(report), versions).errors.includes('report-hash-mismatch'))
})

test('runner捕获指定assessment与前问上下文，明确unclear被误判correct会报告失败', async () => {
  const { runEvaluation } = await import('../scripts/eval-runner.mjs')
  let version = 0
  const turns = []
  const report = await runEvaluation({ kind: 'dialogue', versions, fixtures: [{
    id: 'assessment', goalType: 'reading', taskId: 'reading-01', goalText: 'Find clues',
    studentTurns: [{ text: 'I do not know.', expectedAssessment: 'unclear' },
      { text: 'I found a clue.', expectedAssessment: 'review' }],
  }], callService: async ({ path, body }) => {
    version++
    if (path === '/api/sessions') turns.push({ role: 'ai', content: 'What clues can you find?' })
    if (path.endsWith('/turns')) turns.push({ role: 'student', content: body.text }, {
      role: 'ai', content: turns.length === 1 ? 'Where could you look next?' : 'What makes you think that?',
    })
    const done = path.endsWith('/finish')
    return { response: { session: { sessionId: 'evaluation', version, source: 'model',
      phase: done ? 'done' : 'chat', turns }, ...(done ? { record: { completed: true } } : {}) },
      guard: { assessment: 'correct' } }
  } })
  assert.deepEqual(report.caseManifest[0].expectedAssessments, ['unclear', null])
  assert.equal(report.outputs[1].previousQuestion, 'What clues can you find?')
  assert.equal(report.outputs[1].studentInput.text, 'I do not know.')
  assert.ok(report.errors.includes('assessment-mismatch:assessment:0'))
  assert.ok(!report.errors.includes('assessment-mismatch:assessment:1'))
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


test('runner保留qualityIssue为空时的questionCheck索引与拒绝原因证据', async () => {
  const { runEvaluation } = await import('../scripts/eval-runner.mjs')
  const questionCheck = { requested_info: 'line two people selection', prior_question: 0, supplied_fact: 1 }
  const reasons = ['judge-question-prior-reference', 'judge-question-supplied-reference']
  const turns = []; let version = 0
  const report = await runEvaluation({ kind: 'dialogue', versions, fixtures: [{
    id: 'question-evidence', goalType: 'reading', taskId: 'reading-01', goalText: 'Find clues',
    studentTurns: [{ text: 'I do not know.', expectedAssessment: 'unclear' }],
  }], callService: async ({ path, body }) => {
    if (path === '/api/sessions') turns.push({ role: 'ai', content: 'Which part talks about people?' })
    if (path.endsWith('/turns')) turns.push({ role: 'student', content: body.text },
      { role: 'ai', content: 'What does the first letter sound like?' })
    const done = path.endsWith('/finish')
    return { response: { session: { sessionId: 'question-evidence', version: ++version, source: 'repaired',
      phase: done ? 'done' : 'chat', turns }, ...(done ? { record: { completed: true } } : {}) },
      guard: { assessment: 'unclear', qualityIssue: null, questionCheck, reasons, calls: [], loadedSkills: [] } }
  } })
  const evidence = report.outputs.find(output => output.phase === 'turn').onlineJudge
  assert.equal(evidence.qualityIssue, null)
  assert.deepEqual(evidence.questionCheck, questionCheck)
  assert.deepEqual(evidence.reasons, reasons)
  assert.equal(report.failures.length, 0)
  assert.equal(report.status, 'REVIEW_REQUIRED')
})
