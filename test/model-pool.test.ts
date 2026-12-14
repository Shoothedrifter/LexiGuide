import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ModelBudget } from '../server/model/budget.ts'
import { createModelClient, ModelError } from '../server/model/client.ts'
import type { ModelClient } from '../server/model/client.ts'
import { createModelPool } from '../server/model/pool.ts'
import type { ModelPoolAttempt } from '../server/model/pool.ts'

const messages = [{ role: 'user' as const, content: 'Use the excerpt to guide the learner.' }]
const reply = { text: 'Which word gives you a clue?', toolCalls: [], usage: { total_tokens: 12 }, elapsedMs: 1 }
const completion = (text = reply.text, finishReason = 'stop') => Response.json({
  choices: [{ message: { content: text }, finish_reason: finishReason }],
  usage: reply.usage,
})
const sameInput = (init?: RequestInit): string => {
  const body = JSON.parse(String(init?.body))
  assert.deepEqual(body.messages, messages)
  return body.model
}

test('限流跳过 Retry-After，按不同模型的顺序切换并共享整轮次数', async () => {
  const called: string[] = []
  const attempts: ModelPoolAttempt[] = []
  const client = createModelClient({
    apiKey: 'test-key',
    sleep: async () => assert.fail('模型池内不应在限流后睡眠'),
    fetch: async (_, init) => {
      const model = sameInput(init)
      called.push(model)
      if (model === 'primary') return new Response('PRIVATE UPSTREAM DATA', { status: 429, headers: { 'Retry-After': '90' } })
      if (model === 'secondary') return new Response(null, { status: 503 })
      return completion()
    },
  })
  const budget = new ModelBudget()
  const result = await createModelPool(client).chat({
    model: 'primary', fallbackModels: ['primary', 'secondary', 'secondary', 'tertiary'],
    budget, messages, onAttempt: entry => attempts.push(entry),
  })
  assert.equal(result.text, reply.text)
  assert.deepEqual(called, ['primary', 'secondary', 'tertiary'])
  assert.deepEqual(attempts.map(({ model, errorCode, status }) => [model, errorCode, status]), [
    ['primary', 'UPSTREAM', 429], ['secondary', 'UPSTREAM', 503], ['tertiary', undefined, undefined],
  ])
  assert.equal(attempts.at(-1)?.usage.total_tokens, 12)
  assert.ok(attempts.every(entry => Number.isFinite(entry.elapsedMs) && entry.elapsedMs >= 0))
  assert.doesNotMatch(JSON.stringify(attempts), /PRIVATE|test-key/)
  assert.equal(budget.attempts, 3)
  assert.equal(budget.retries, 0)
})

test('网络、响应截断、坏 JSON 和应用格式无效时改走备选', async () => {
  const fixtures = [
    { code: 'NETWORK', respond: () => { throw new TypeError('network') } },
    { code: 'INVALID_RESPONSE', respond: () => new Response('not JSON') },
    { code: 'INVALID_RESPONSE', respond: () => completion('Incomplete response', 'length') },
    { code: 'INVALID_RESPONSE', respond: () => completion('Wrong request format') },
  ]
  for (const { code, respond } of fixtures) {
    const attempts: ModelPoolAttempt[] = []
    const client = createModelClient({ apiKey: 'test-key', fetch: async (_, init) => {
      if (sameInput(init) === 'primary') return respond()
      return completion()
    } })
    const result = await createModelPool(client).chat({
      model: 'primary', fallbackModels: ['backup'], budget: new ModelBudget(), messages,
      accept: candidate => candidate.text === reply.text, onAttempt: entry => attempts.push(entry),
    })
    assert.equal(result.text, reply.text)
    assert.deepEqual(attempts.map(x => x.errorCode), [code, undefined])
  }
})

test('判定返回有效的拒绝结果时仍按首个成功模型返回', async () => {
  const judgement = '{"student_answer":"unclear","leaks_answer":true}'
  const called: string[] = []
  const client = createModelClient({ apiKey: 'test-key', fetch: async (_, init) => {
    const model = sameInput(init)
    called.push(model)
    return completion(model === 'primary' ? judgement : '{"student_answer":"correct","leaks_answer":false}')
  } })
  const result = await createModelPool(client).chat({
    model: 'primary', fallbackModels: ['backup'], budget: new ModelBudget(), messages,
    accept: candidate => typeof JSON.parse(candidate.text).leaks_answer === 'boolean',
  })
  assert.equal(result.text, judgement)
  assert.deepEqual(called, ['primary'])
})

test('主模型超时时先中止原调用，再启动后备模型', async () => {
  const attempts: ModelPoolAttempt[] = []
  let primarySignal: AbortSignal | null | undefined
  const client = createModelClient({ apiKey: 'test-key', fetch: async (_, init) => {
    if (sameInput(init) === 'primary') {
      primarySignal = init?.signal
      return new Promise<Response>(() => {})
    }
    assert.equal(primarySignal?.aborted, true)
    return completion()
  } })
  const result = await createModelPool(client).chat({
    model: 'primary', fallbackModels: ['backup'], budget: new ModelBudget(), messages,
    attemptTimeoutMs: 50, onAttempt: entry => attempts.push(entry),
  })
  assert.equal(result.text, reply.text)
  assert.deepEqual(attempts.map(({ model, errorCode }) => [model, errorCode]), [
    ['primary', 'TIMEOUT'], ['backup', undefined],
  ])
})

test('认证、余额和无效请求错误直接终止，用户取消也不切换模型', async () => {
  for (const status of [400, 401, 402, 403, 404, 501]) {
    const called: string[] = []
    const client = createModelClient({ apiKey: 'test-key', fetch: async (_, init) => {
      called.push(sameInput(init))
      return new Response(null, { status })
    } })
    await assert.rejects(createModelPool(client).chat({
      model: 'primary', fallbackModels: ['backup'], budget: new ModelBudget(), messages,
    }), { status })
    assert.deepEqual(called, ['primary'])
  }
  const controller = new AbortController()
  let calls = 0
  const attempts: ModelPoolAttempt[] = []
  const client = createModelClient({ apiKey: 'test-key', fetch: async () => {
    calls++
    queueMicrotask(() => controller.abort())
    return new Promise<Response>(() => {})
  } })
  await assert.rejects(createModelPool(client).chat({
    model: 'primary', fallbackModels: ['backup'], budget: new ModelBudget(), messages,
    signal: controller.signal, onAttempt: entry => attempts.push(entry),
  }), { name: 'AbortError' })
  assert.equal(calls, 1)
  assert.equal(attempts[0].errorCode, 'ABORTED')
})

test('主阶段预留后续的时间与次数，后备同样受整轮总预算限制', async () => {
  const called: Array<[string, number | undefined]> = []
  const budget = new ModelBudget({ timeoutMs: 1000, maxAttempts: 3, now: () => 0 })
  const client: ModelClient = { async chat(input) {
    called.push([input.model, input.perCallTimeoutMs])
    assert.equal(input.budget, budget)
    input.budget.acquireAttempt()
    if (input.model === 'judge') return reply
    throw new ModelError('rate limit', 'UPSTREAM', 429)
  } }
  const pool = createModelPool(client)
  await assert.rejects(pool.chat({
    model: 'primary', fallbackModels: ['backup', 'extra'], budget, messages, reserveMs: 200, reserveAttempts: 1,
  }), { status: 429 })
  assert.deepEqual(called, [['primary', 400], ['backup', 800]])
  assert.equal(budget.remainingAttempts(), 1)
  assert.equal((await pool.chat({ model: 'judge', budget, messages })).text, reply.text)
  assert.equal(budget.remainingAttempts(), 0)
  await assert.rejects(pool.chat({ model: 'judge', budget, messages }), /预算/)
})

test('没有换模型配置时仍支持同模型的旧重试行为', async () => {
  let calls = 0
  const client = createModelClient({
    apiKey: 'test-key', sleep: async () => {},
    fetch: async () => ++calls === 1 ? new Response(null, { status: 429 }) : completion(),
  })
  const budget = new ModelBudget()
  assert.equal((await createModelPool(client).chat({ model: 'single', budget, messages })).text, reply.text)
  assert.equal(calls, 2)
  assert.equal(budget.retries, 1)
})
