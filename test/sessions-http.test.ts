import { test } from 'node:test'
import assert from 'node:assert/strict'
import { startApp } from '../server/app.ts'
import { clientHeaders } from '../shared/client-headers.ts'

test('健康检查可无头，所有业务API须自定义头且原始LLM路由取消', async () => {
  const app = await startApp()
  try {
    const health = await fetch(`${app.url}/api/health`)
    assert.equal(health.status, 200)
    assert.equal((await health.json()).mode, 'template')
    assert.equal((await fetch(`${app.url}/api/sessions`, { method: 'POST', body: '{}' })).status, 403)
    assert.equal((await fetch(`${app.url}/api/llm`, { method: 'POST', headers: clientHeaders(true), body: '{}' })).status, 404)
  } finally { await app.close() }
})
test('非法JSON、字段和体积在调用service前拒绝', async () => {
  let calls = 0
  const app = await startApp({ service: { create: async () => { calls++; throw Error('不应调用') }, execute: async () => { throw Error('不应调用') }, get: async () => { throw Error('不应调用') }, delete: async () => { throw Error('不应调用') } } })
  try {
    for (const body of ['{', '{}', '{"requestId":"not-uuid"}']) {
      assert.equal((await fetch(`${app.url}/api/sessions`, { method: 'POST', headers: clientHeaders(true), body })).status, 400)
    }
    assert.equal((await fetch(`${app.url}/api/sessions`, { method: 'POST', headers: clientHeaders(true), body: JSON.stringify({ long: 'x'.repeat(66000) }) })).status, 413)
    assert.equal(calls, 0)
  } finally { await app.close() }
})
test('限流返回429并不提供跨域许可', async () => {
  const app = await startApp({ limits: { global: 2, ip: 2, create: 1, session: 1 } })
  try {
    const first = await fetch(`${app.url}/api/health`)
    assert.equal(first.headers.get('access-control-allow-origin'), null)
    await fetch(`${app.url}/api/health`)
    assert.equal((await fetch(`${app.url}/api/health`)).status, 429)
  } finally { await app.close() }
})
