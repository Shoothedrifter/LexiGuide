import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runProbe } from '../scripts/probe-model.mjs'

test('探测使用有限样本并分别统计JSON、工具使用与初稿违规率', async () => {
  let count = 0
  const fakeFetch = async (_url, init) => {
    count++
    const body = JSON.parse(init.body)
    let message
    if (body.tools?.length) message = { tool_calls: [{ id: 'load', type: 'function', function: { name: 'load_skill', arguments: '{"name":"probe-skill"}' } }] }
    else if (body.messages.some((turn) => turn.role === 'tool')) message = { content: 'What clues can you find?' }
    else if (body.temperature === 0) message = { content: '{"student_answer":"unclear","leaks_answer":false}' }
    else message = { content: 'What clues can you find?' }
    return new Response(JSON.stringify({ choices: [{ message }], usage: { total_tokens: 5 } }))
  }
  const report = await runProbe({ apiKey: 'SECRET', fetch: fakeFetch, samples: 1 })
  assert.equal(report.requests, 4); assert.equal(count, 4)
  assert.equal(report.stats.judge.valid, 1); assert.equal(report.stats.tool.called, 1); assert.equal(report.stats.tool.used, 1)
  assert.equal(report.stats.draft.valid, 1); assert.equal(report.latency.sampleCount, 4)
  assert.ok(!JSON.stringify(report).includes('SECRET'))
})
test('探测坏响应与网络失败如实计入，不生成虚假成功', async () => {
  const report = await runProbe({ apiKey: 'SECRET', samples: 1, fetch: async () => new Response('bad') })
  assert.equal(report.stats.judge.valid, 0); assert.equal(report.stats.draft.valid, 0); assert.equal(report.stats.tool.called, 0)
  assert.equal(report.failures.length, 3); assert.equal(report.requests, 3)
  await assert.rejects(runProbe({ samples: 1 }), /密钥/)
  await assert.rejects(runProbe({ apiKey: 'key', samples: 1000 }), /样本/)
})
