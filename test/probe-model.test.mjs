import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runProbe, parseProbeJudgement } from '../scripts/probe-model.mjs'

test('探测使用有限样本并分别统计JSON、工具使用与初稿违规率', async () => {
  let count = 0
  const fakeFetch = async (_url, init) => {
    count++
    const body = JSON.parse(init.body)
    let message
    if (body.tools?.length) message = { tool_calls: [{ id: 'load', type: 'function', function: { name: 'load_skill', arguments: '{"name":"probe-skill"}' } }] }
    else if (body.messages.some((turn) => turn.role === 'tool')) message = { content: 'What clues can you find?' }
    else if (body.temperature === 0) message = { content: '{"student_answer":"unclear","leaks_answer":false,"quality_issue":"none","question_check":{"requested_info":"new information","prior_question":null,"supplied_fact":null}}' }
    else message = { content: 'What clues can you find?' }
    return new Response(JSON.stringify({ choices: [{ message }], usage: { total_tokens: 5 } }))
  }
  const report = await runProbe({ apiKey: 'SECRET', fetch: fakeFetch, samples: 1 })
  assert.equal(report.requests, 4); assert.equal(count, 4)
  assert.equal(report.stats.judge.valid, 1); assert.equal(report.stats.tool.called, 1); assert.equal(report.stats.tool.used, 1)
  assert.equal(report.stats.draft.valid, 1); assert.equal(report.latency.sampleCount, 4)
  assert.ok(!JSON.stringify(report).includes('SECRET'))
})

test('诊断器使用四字段问题证据协议，不把缺少判定当作成功', () => {
  assert.equal(parseProbeJudgement('{"student_answer":"correct","leaks_answer":false}'), null)
  assert.equal(parseProbeJudgement('{"student_answer":"correct","leaks_answer":false,"quality_issue":"unknown"}'), null)
  for (const issue of ['repeated-question', 'ungrounded-source']) {
    const value = { student_answer: 'correct', leaks_answer: false, quality_issue: issue,
      question_check: { requested_info: 'new information', prior_question: null, supplied_fact: null } }
    assert.deepEqual(parseProbeJudgement(JSON.stringify(value)), value)
  }
})
test('探测坏响应与网络失败如实计入，不生成虚假成功', async () => {
  const report = await runProbe({ apiKey: 'SECRET', samples: 1, fetch: async () => new Response('bad') })
  assert.equal(report.stats.judge.valid, 0); assert.equal(report.stats.draft.valid, 0); assert.equal(report.stats.tool.called, 0)
  assert.equal(report.failures.length, 3); assert.equal(report.requests, 3)
  await assert.rejects(runProbe({ samples: 1 }), /密钥/)
  await assert.rejects(runProbe({ apiKey: 'key', samples: 1000 }), /样本/)
})


test('问题证据必须精确包含信息描述和可空非负整数引用', () => {
  const check = { requested_info: 'new information', prior_question: null, supplied_fact: null }
  const base = { student_answer: 'unclear', leaks_answer: false, quality_issue: 'none' }
  const parse = question_check => parseProbeJudgement(JSON.stringify({ ...base, question_check }))
  assert.equal(parseProbeJudgement(JSON.stringify(base)), null)
  for (const question_check of [check, { ...check, prior_question: 0 }, { ...check, supplied_fact: 0 },
    { ...check, requested_info: 'x'.repeat(160) }]) assert.deepEqual(parse(question_check)?.question_check, question_check)
  const invalid = [null, [], {}, 'information', { requested_info: 'x', prior_question: null },
    { ...check, extra: null }, ...['', '   ', null, true, 0, [], 'x'.repeat(161)].map(requested_info => ({ ...check, requested_info }))]
  for (const field of ['prior_question', 'supplied_fact']) {
    for (const value of [-1, true, false, 0.5, '0', [], {}]) invalid.push({ ...check, [field]: value })
  }
  for (const question_check of invalid) assert.equal(parse(question_check), null)
  assert.equal(parseProbeJudgement(JSON.stringify({ ...base, question_check: check, extra: null })), null)
})
