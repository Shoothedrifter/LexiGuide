import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ModelBudget } from '../server/model/budget.ts'
import { createModelClient, ModelError } from '../server/model/client.ts'
const completion = (content = 'What do you think?') => new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { total_tokens: 12 } }))
const request = () => ({ model: 'test', messages: [{ role: 'user' as const, content: 'hi' }], budget: new ModelBudget() })

test('客户端组装OpenAI路径与服务端密钥并返回用量', async () => {
  let seen: any
  const client = createModelClient({ apiKey: 'secret', upstream: 'https://example.test', fetch: async (url: any, init: any) => { seen = { url, init }; return completion() } })
  const result = await client.chat(request())
  assert.equal(result.text, 'What do you think?'); assert.equal(result.usage.total_tokens, 12)
  assert.equal(seen.url, 'https://example.test/v1/chat/completions')
  assert.equal(seen.init.headers.Authorization, 'Bearer secret')
  assert.equal(JSON.parse(seen.init.body).thinking.type, 'disabled')
})
test('429重试一次，401和坏JSON不重试', async () => {
  let calls = 0
  const client = createModelClient({ apiKey: 'key', fetch: async () => ++calls === 1 ? new Response('', { status: 429 }) : completion(), sleep: async () => {} })
  await client.chat(request()); assert.equal(calls, 2)
  for (const response of [new Response('', { status: 401 }), new Response('bad')]) {
    calls = 0
    const bad = createModelClient({ apiKey: 'key', fetch: async () => { calls++; return response } })
    await assert.rejects(bad.chat(request())); assert.equal(calls, 1)
  }
})
test('工具调用按结构解析，空内容/坏调用拒绝', async () => {
  const client = createModelClient({ apiKey: 'key', fetch: async () => new Response(JSON.stringify({ choices: [{ message: { tool_calls: [{ id: 'c1', type: 'function', function: { name: 'load_skill', arguments: '{"name":"test"}' } }] } }] })) })
  assert.equal((await client.chat(request())).toolCalls[0].function.name, 'load_skill')
  const bad = createModelClient({ apiKey: 'key', fetch: async () => completion('') })
  await assert.rejects(bad.chat(request()))
})
test('预算耗尽不调用fetch，外部取消不伪装上游超时', async () => {
  let calls = 0; let clock = 0
  const budget = new ModelBudget({ timeoutMs: 10, now: () => clock }); clock = 10
  const client = createModelClient({ apiKey: 'key', fetch: async () => { calls++; return completion() } })
  await assert.rejects(client.chat({ ...request(), budget })); assert.equal(calls, 0)
  const controller = new AbortController(); controller.abort()
  await assert.rejects(client.chat({ ...request(), signal: controller.signal }), { name: 'AbortError' })
})
test('响应体卡住受单次超时限制，即使fake fetch忽略signal', async () => {
  const client = createModelClient({ apiKey: 'key', perCallTimeoutMs: 15, fetch: async () => new Response(new ReadableStream({ start() {} })) })
  await assert.rejects(client.chat(request()), /超时/)
})
test('网络错误后共享重试预算不在第二次chat重置', async () => {
  let calls = 0
  const client = createModelClient({ apiKey: 'key', sleep: async () => {}, fetch: async () => { calls++; throw new TypeError('network') } })
  const shared = request(); await assert.rejects(client.chat(shared)); assert.equal(calls, 2)
  await assert.rejects(client.chat(shared)); assert.equal(calls, 3)
})
test('失败包含可诊断分类、状态与耗时，不包含上游body或密钥', async () => {
  const cases = [
    { fetch: async () => new Response('PRIVATE UPSTREAM BODY', { status: 401 }), code: 'UPSTREAM', status: 401 },
    { fetch: async () => new Response('PRIVATE BAD JSON', { status: 200 }), code: 'INVALID_RESPONSE', status: 200 },
    { fetch: async () => { throw new TypeError('PRIVATE NETWORK DETAILS') }, code: 'NETWORK', status: undefined },
  ]
  for (const fixture of cases) {
    const client = createModelClient({ apiKey: 'PRIVATE API KEY', fetch: fixture.fetch, sleep: async () => {} })
    await assert.rejects(client.chat(request()), (error: unknown) => {
      assert.ok(error instanceof ModelError)
      assert.equal(error.code, fixture.code); assert.equal(error.status, fixture.status)
      assert.ok(Number.isFinite((error as ModelError & { elapsedMs?: number }).elapsedMs))
      assert.ok(((error as ModelError & { elapsedMs?: number }).elapsedMs ?? -1) >= 0)
      assert.ok(!JSON.stringify(error).includes('PRIVATE'))
      assert.ok(!error.message.includes('PRIVATE'))
      return true
    })
  }
})
test('响应体超时失败同样携带TIMEOUT分类和耗时', async () => {
  const client = createModelClient({ apiKey: 'key', perCallTimeoutMs: 10, fetch: async () => new Response(new ReadableStream({ start() {} })) })
  await assert.rejects(client.chat(request()), (error: unknown) => {
    assert.ok(error instanceof ModelError); assert.equal(error.code, 'TIMEOUT')
    assert.ok(((error as ModelError & { elapsedMs?: number }).elapsedMs ?? -1) >= 0)
    return true
  })
})
