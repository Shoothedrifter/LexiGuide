/** 新服务的静态托管和语音代理迁移回归；只连接本机假上游。 */
import { test, before, after } from 'node:test'
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request } from 'node:http'
import type { RequestListener } from 'node:http'
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { startApp } from '../server/app.ts'
import { clientHeaders } from '../shared/client-headers.ts'

let root: string
let staticDir: string
before(async () => {
  root = await mkdtemp(join(tmpdir(), 'lexiguide-next-static-'))
  staticDir = join(root, 'dist')
  await mkdir(join(staticDir, 'assets'), { recursive: true })
  for (const [name, body] of [['index.html', '<h1>LexiGuide</h1>'], ['assets/app.js', 'window.test=true'], ['assets/app.css', 'body{}'], ['voice.mp3', 'audio'], ['logo.svg', '<svg/>'], ['settings.json', '{}']]) await writeFile(join(staticDir, name), body)
  await writeFile(join(root, 'dist-secret.txt'), 'secret-outside')
  await symlink(join(root, 'dist-secret.txt'), join(staticDir, 'linked-secret.txt'))
})
after(async () => { await rm(root, { recursive: true, force: true }) })

async function fixture(t: TestContext, handler: RequestListener, timeoutMs = 1000) {
  const upstream = createServer(handler)
  await new Promise<void>((resolve, reject) => { upstream.once('error', reject); upstream.listen(0, '127.0.0.1', resolve) })
  const logs: unknown[] = []
  const upstreamHost = `127.0.0.1:${(upstream.address() as import('node:net').AddressInfo).port}`
  const app = await startApp({ port: 0, host: '127.0.0.1', staticDir, apiKey: 'next-test-key', upstream: `http://${upstreamHost}`, voiceTimeoutMs: timeoutMs, log: (value) => logs.push(value) })
  t.after(async () => {
    app.server.closeAllConnections()
    upstream.closeAllConnections()
    await app.close()
    await new Promise<void>(resolve => upstream.close(() => resolve()))
  })
  return { app, upstreamHost, logs }
}
async function waitFor(condition: () => boolean) {
  const until = Date.now() + 2000
  while (!condition() && Date.now() < until) await delay(10)
  assert.ok(condition(), '应在本机请求完成后观察到对应事件')
}
function rawGet(url: string, path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request(url, { path, method: 'GET' }, res => {
      let body = ''
      res.setEncoding('utf8').on('data', chunk => { body += chunk })
      res.on('end', () => resolve({ status: res.statusCode!, body }))
      res.on('error', reject)
    })
    req.on('error', reject)
    req.end()
  })
}
const ttsBody = JSON.stringify({ model: 'voice-model', input: 'What do you think?', voice: 'anna' })
const postOptions = { method: 'POST', headers: clientHeaders(true), body: ttsBody }

test('新静态托管忽略查询串并返回首页及常见MIME', async t => {
  const { app } = await fixture(t, (_req, res) => res.end())
  for (const path of ['/', '/materials', '/materials/']) {
    const page = await fetch(`${app.url}${path}?from=demo`)
    assert.equal(page.status, 200, path)
    assert.equal(await page.text(), '<h1>LexiGuide</h1>', path)
  }
  assert.equal((await fetch(`${app.url}/materials/missing`)).status, 404)
  for (const [path, mime] of [['assets/app.js', 'text/javascript'], ['assets/app.css', 'text/css'], ['voice.mp3', 'audio/mpeg'], ['logo.svg', 'image/svg+xml'], ['settings.json', 'application/json']]) {
    const response = await fetch(`${app.url}/${path}?v=2`)
    assert.equal(response.status, 200)
    assert.ok(response.headers.get('content-type')?.startsWith(mime))
    await response.arrayBuffer()
  }
  const head = await fetch(`${app.url}/assets/app.js`, { method: 'HEAD' })
  assert.equal(head.status, 200)
  assert.equal(await head.text(), '')
})
test('原始静态路径、编码路径和符号链接都不能越过静态根目录', async t => {
  const { app } = await fixture(t, (_req, res) => res.end())
  for (const path of ['/../dist-secret.txt', '/%2e%2e/dist-secret.txt', '/..%2fdist-secret.txt', '/linked-secret.txt', '/%zz']) {
    const result = await rawGet(app.url, path)
    assert.equal(result.status, 404, path)
    assert.doesNotMatch(result.body, /secret-outside/)
  }
})
test('TTS改写路径并保留查询串/body/业务头，上游Host和密钥由服务端设置', async t => {
  let received: { path?: string; body: string; headers: import('node:http').IncomingHttpHeaders } | undefined
  const { app, upstreamHost } = await fixture(t, (req, res) => {
    let body = ''
    req.setEncoding('utf8').on('data', chunk => { body += chunk })
    req.on('end', () => { received = { path: req.url, body, headers: req.headers }; res.writeHead(200, { 'content-type': 'audio/mpeg' }); res.end('mp3') })
  })
  const result = await fetch(`${app.url}/api/tts?trace=1&voice=anna`, { ...postOptions, headers: { ...clientHeaders(true), authorization: 'Bearer forged', cookie: 'session=private', forwarded: 'for=private', 'x-forwarded-for': '10.0.0.1', 'x-forwarded-host': 'private.example' } })
  assert.equal(result.status, 200)
  assert.equal(result.headers.get('content-type'), 'audio/mpeg')
  assert.equal(await result.text(), 'mp3')
  assert.equal(received?.path, '/v1/audio/speech?trace=1&voice=anna')
  assert.equal(received?.body, ttsBody)
  assert.equal(received?.headers.authorization, 'Bearer next-test-key')
  assert.equal(received?.headers.host, upstreamHost)
  assert.equal(received?.headers['content-type'], 'application/json')
  for (const name of ['cookie', 'forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-lexiguide-client']) assert.equal(received?.headers[name], undefined, name)
})
test('Claire 和 Bella 使用各自的参考音频，Alex 和 Anna 使用原有预置音色，Diana 使用 Claire 的预置音色', async t => {
  const received: Array<{ input: string; speed: number; voice: string; references?: Array<{ audio: string; text: string }> }> = []
  const { app } = await fixture(t, (req, res) => {
    let body = ''
    req.setEncoding('utf8').on('data', chunk => { body += chunk })
    req.on('end', () => { received.push(JSON.parse(body)); res.end('mp3') })
  })
  const model = 'FunAudioLLM/CosyVoice2-0.5B'
  const input = 'What do you notice? '.repeat(30).slice(0, 500)
  const clientReference = { audio: 'data:audio/mpeg;base64,dGVzdA==', text: 'Caller-supplied reference.' }
  const settings = [
    { name: 'claire', speed: 1, expectedSpeed: 0.96, referenceText: /^The lighthouse keeper/ },
    { name: 'bella', speed: 0.8, expectedSpeed: 0.736, referenceText: /^I followed the line/ },
  ]
  const referenceAudio = new Set<string>()
  for (const { name, speed, expectedSpeed, referenceText } of settings) {
    const voice = `${model}:${name}`
    const result = await fetch(`${app.url}/api/tts`, {
      ...postOptions,
      body: JSON.stringify({ model, input, speed, voice, references: [clientReference] }),
    })
    assert.equal(result.status, 200)
    await result.arrayBuffer()
    const actual = received.at(-1)!
    assert.equal(actual.voice, '')
    assert.equal(actual.input, input)
    assert.ok(Math.abs(actual.speed - expectedSpeed) < 1e-9)
    assert.equal(actual.references?.length, 1)
    const [reference] = actual.references!
    assert.match(reference.text, referenceText)
    assert.match(reference.audio, /^data:audio\/mpeg;base64,[A-Za-z0-9+/=]+$/)
    assert.notEqual(reference.audio, clientReference.audio)
    referenceAudio.add(reference.audio)
  }
  assert.equal(referenceAudio.size, 2)

  for (const [character, preset] of [['diana', 'claire'], ['anna', 'anna'], ['alex', 'alex']]) {
    const payload = { model, input, speed: 1.2, voice: `${model}:${character}` }
    const result = await fetch(`${app.url}/api/tts`, { ...postOptions, body: JSON.stringify(payload) })
    assert.equal(result.status, 200)
    await result.arrayBuffer()
    assert.deepEqual(received.at(-1), { ...payload, voice: `${model}:${preset}` })
  }
})
test('ASR保留multipart原始body与boundary并改写上游路径', async t => {
  const body = '--speech-boundary\r\nContent-Disposition: form-data; name="model"\r\n\r\nasr-model\r\n--speech-boundary--\r\n'
  let received: { path?: string; body: string; type?: string } | undefined
  const { app } = await fixture(t, (req, res) => {
    let data = ''
    req.setEncoding('utf8').on('data', chunk => { data += chunk })
    req.on('end', () => { received = { path: req.url, body: data, type: req.headers['content-type'] }; res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"text":"A new city"}') })
  })
  const response = await fetch(`${app.url}/api/asr?language=en`, { method: 'POST', headers: { ...clientHeaders(), 'Content-Type': 'multipart/form-data; boundary=speech-boundary' }, body })
  assert.deepEqual(await response.json(), { text: 'A new city' })
  assert.deepEqual(received, { path: '/v1/audio/transcriptions?language=en', body, type: 'multipart/form-data; boundary=speech-boundary' })
})
test('上游非2xx保留状态/body并记录脱敏日志，不能注入cookie或CORS', async t => {
  const { app, logs } = await fixture(t, (req, res) => { req.resume(); res.writeHead(503, { 'content-type': 'application/json', 'set-cookie': 'private=1', 'access-control-allow-origin': '*' }); res.end('{"error":"busy"}') })
  const result = await fetch(`${app.url}/api/tts`, postOptions)
  assert.equal(result.status, 503)
  assert.equal(await result.text(), '{"error":"busy"}')
  assert.equal(result.headers.get('set-cookie'), null)
  assert.equal(result.headers.get('access-control-allow-origin'), null)
  assert.ok(logs.some(value => JSON.stringify(value).includes('voice_upstream_status')))
  assert.doesNotMatch(JSON.stringify(logs), /next-test-key|session=private/)
})
test('半截语音body使客户端失败并记录响应中断，进程仍服务健康检查', async t => {
  const { app, logs } = await fixture(t, (req, res) => {
    req.resume()
    res.writeHead(200, { 'content-type': 'audio/mpeg', 'content-length': '1000' })
    res.flushHeaders()
    res.write('partial')
    setImmediate(() => res.destroy())
  })
  await assert.rejects(async () => { const result = await fetch(`${app.url}/api/tts`, postOptions); await result.arrayBuffer() })
  await waitFor(() => logs.some(value => JSON.stringify(value).includes('voice_response_interrupted')))
  assert.equal((await fetch(`${app.url}/api/health`)).status, 200)
  assert.doesNotMatch(JSON.stringify(logs), /next-test-key/)
})
test('语音上游总超时返回504并撤销上游', async t => {
  let closed = false
  const { app, logs } = await fixture(t, (req, res) => { req.resume(); res.once('close', () => { closed = true }) }, 30)
  const response = await fetch(`${app.url}/api/tts`, postOptions)
  assert.equal(response.status, 504)
  assert.equal((await response.json()).error.code, 'UPSTREAM_TIMEOUT')
  await waitFor(() => closed)
  assert.ok(logs.some(value => JSON.stringify(value).includes('voice_request_failed')))
})
test('客户端取消语音下载撤销上游且不误记上游故障', async t => {
  let closed = false
  const { app, logs } = await fixture(t, (req, res) => {
    req.resume()
    res.once('close', () => { closed = true })
    res.writeHead(200, { 'content-type': 'audio/mpeg' })
    res.write('starting')
  })
  const controller = new AbortController()
  const response = await fetch(`${app.url}/api/tts`, { ...postOptions, signal: controller.signal })
  const reading = response.arrayBuffer()
  controller.abort()
  await assert.rejects(reading)
  await waitFor(() => closed)
  assert.equal(logs.length, 0)
})
test('上游连接失败返回502，之后同进程仍可处理静态请求', async t => {
  const probe = createServer()
  await new Promise<void>(resolve => probe.listen(0, '127.0.0.1', resolve))
  const port = (probe.address() as import('node:net').AddressInfo).port
  await new Promise<void>(resolve => probe.close(() => resolve()))
  const logs: unknown[] = []
  const app = await startApp({ staticDir, apiKey: 'next-test-key', upstream: `http://127.0.0.1:${port}`, log: value => logs.push(value) })
  t.after(() => { app.server.closeAllConnections(); return app.close() })
  const failed = await fetch(`${app.url}/api/tts`, postOptions)
  assert.equal(failed.status, 502)
  await failed.arrayBuffer()
  const page = await fetch(`${app.url}/`)
  assert.equal(page.status, 200)
  await page.arrayBuffer()
  assert.ok(logs.some(value => JSON.stringify(value).includes('voice_request_failed')))
})
test('TTS字段与ASR体积超限在付费上游之前拒绝', async t => {
  let calls = 0
  const { app } = await fixture(t, (req, res) => { calls++; req.resume(); res.end() })
  for (const body of ['{', '{}', JSON.stringify({ input: 'x'.repeat(501) })]) {
    const result = await fetch(`${app.url}/api/tts`, { ...postOptions, body })
    assert.equal(result.status, 400)
    await result.arrayBuffer()
  }
  const audio = await fetch(`${app.url}/api/asr`, { method: 'POST', headers: clientHeaders(), body: Buffer.alloc(5 * 1024 * 1024 + 1) })
  assert.equal(audio.status, 413)
  await audio.arrayBuffer()
  assert.equal(calls, 0)
})
test('上游持续滴流也受总超时约束，不能重复写已发出的响应头', async t => {
  let closed = false
  const { app, logs } = await fixture(t, (req, res) => {
    req.resume()
    res.writeHead(200, { 'content-type': 'audio/mpeg' })
    res.write('first')
    const timer = setInterval(() => res.write('more'), 5)
    res.once('close', () => { closed = true; clearInterval(timer) })
  }, 40)
  await assert.rejects(async () => { const response = await fetch(`${app.url}/api/tts`, postOptions); await response.arrayBuffer() })
  await waitFor(() => closed)
  assert.ok(logs.some(value => JSON.stringify(value).includes('voice_request_failed')))
  assert.equal((await fetch(`${app.url}/api/health`)).status, 200)
})
