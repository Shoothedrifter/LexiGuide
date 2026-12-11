/**
 * 生产服务器（server.mjs）测试
 *
 * 验证三件事：dist 静态托管、/api/* 转发（含上游出错时的降级与日志）、启动前的配置校验。
 * 转发目标用本地假上游替代硅基流动（外部服务），
 * 断言的是本服务器在边界上发出的请求与返回的响应。
 */
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request as httpRequest } from 'node:http'
import { connect } from 'node:net'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startServer } from '../server.mjs'

/** 起一个临时 HTTP 服务器，返回 { url, port, close }；close 会强制断开残留连接 */
async function serve(handler) {
  const server = createServer(handler)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    port: server.address().port,
    close: () => {
      server.closeAllConnections()
      return new Promise((resolve) => server.close(resolve))
    },
  }
}

/** 先占用再释放一个端口，得到一个确定没人监听的上游地址 */
async function deadUpstreamUrl() {
  const probe = await serve()
  const url = probe.url
  await probe.close()
  return url
}

/** 用指定上游另起一个服务器实例，静态目录共用 before 里准备的那份；默认不打印错误日志 */
function startAppWith(upstream, options = {}) {
  return startServer({
    port: 0,
    host: '127.0.0.1',
    staticDir,
    upstream,
    apiKey: 'test-key',
    log: () => {},
    ...options,
  })
}

/** ms 后以 value 结算的 Promise；不阻止进程退出 */
function later(ms, value) {
  return new Promise((resolve) => setTimeout(resolve, ms, value).unref())
}

/** 轮询到条件成立返回 true；timeout 内一直不成立返回 false */
async function waitUntil(condition, timeout = 3000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (condition()) return true
    await later(10)
  }
  return condition()
}

/** 断言服务器拒绝启动；万一启动成功了先关掉它，否则监听中的端口会让测试进程挂住 */
async function assertRefusesToStart(options, pattern) {
  const outcome = await startServer(options).then(
    (started) => started.close().then(() => null),
    (err) => err
  )

  assert.ok(outcome, '应当拒绝启动，却启动成功了')
  assert.match(outcome.message, pattern)
}

/** 假上游：记录收到的每个请求，固定返回 200 + JSON */
async function startFakeUpstream() {
  const received = []
  const server = await serve((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      received.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString(),
      })
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end('{"from":"upstream"}')
    })
  })
  return { received, host: new URL(server.url).host, ...server }
}

let upstream
let app
let root
let staticDir

before(async () => {
  root = await mkdtemp(join(tmpdir(), 'lexiguide-test-'))
  // 测试专用静态目录：结构同 dist/（index.html + assets/），放在 root 之下
  staticDir = join(root, 'dist')
  await mkdir(staticDir)
  await writeFile(join(staticDir, 'index.html'), '<h1>LexiGuide test page</h1>')
  // 文件名以 dist 开头：前缀检查若漏掉路径分隔符，也会被穿越测试抓到
  await writeFile(join(root, 'dist-secret.txt'), 'top secret')
  upstream = await startFakeUpstream()
  app = await startAppWith(upstream.url)
})

after(async () => {
  await app.close()
  await upstream.close()
  await rm(root, { recursive: true, force: true })
})

beforeEach(() => {
  upstream.received.length = 0
})

test('POST /api/llm 到达上游的 /v1/chat/completions', async () => {
  await fetch(`${app.url}/api/llm`, { method: 'POST', body: '{}' })

  assert.equal(upstream.received.length, 1)
  assert.equal(upstream.received[0].method, 'POST')
  assert.equal(upstream.received[0].url, '/v1/chat/completions')
})

test('上游响应原样回传给客户端', async () => {
  const res = await fetch(`${app.url}/api/llm`, { method: 'POST', body: '{}' })

  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'application/json')
  assert.equal(await res.text(), '{"from":"upstream"}')
})

test('POST 的请求体原样转发给上游', async () => {
  await fetch(`${app.url}/api/llm`, { method: 'POST', body: '{"messages":[]}' })

  assert.equal(upstream.received[0].body, '{"messages":[]}')
})

test('请求的 content-type 原样转发给上游', async () => {
  await fetch(`${app.url}/api/llm`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{"messages":[]}',
  })

  assert.equal(upstream.received[0].headers['content-type'], 'application/json')
})

test('POST /api/tts 到达上游的 /v1/audio/speech', async () => {
  const res = await fetch(`${app.url}/api/tts`, { method: 'POST', body: '{}' })

  assert.equal(upstream.received.length, 1)
  assert.equal(upstream.received[0].method, 'POST')
  assert.equal(upstream.received[0].url, '/v1/audio/speech')
  assert.equal(res.status, 200)
})

test('POST /api/asr 到达上游的 /v1/audio/transcriptions', async () => {
  const res = await fetch(`${app.url}/api/asr`, { method: 'POST', body: '{}' })

  assert.equal(upstream.received.length, 1)
  assert.equal(upstream.received[0].method, 'POST')
  assert.equal(upstream.received[0].url, '/v1/audio/transcriptions')
  assert.equal(res.status, 200)
})

test('/api/* 带查询串时仍然转发，查询串原样带给上游', async () => {
  const res = await fetch(`${app.url}/api/llm?trace=1`, { method: 'POST', body: '{}' })

  assert.equal(upstream.received.length, 1)
  assert.equal(upstream.received[0].url, '/v1/chat/completions?trace=1')
  assert.equal(res.status, 200)
})

test('转发请求以服务端密钥鉴权，客户端自带的 authorization 被覆盖', async () => {
  await fetch(`${app.url}/api/llm`, {
    method: 'POST',
    body: '{}',
    headers: { authorization: 'Bearer forged-by-client' },
  })

  assert.equal(upstream.received[0].headers.authorization, 'Bearer test-key')
})

test('转发请求的 Host 指向上游主机，而不是透传客户端的 Host', async () => {
  await fetch(`${app.url}/api/llm`, { method: 'POST', body: '{}' })

  assert.equal(upstream.received[0].headers.host, upstream.host)
})

test('GET / 返回 index.html', async () => {
  const res = await fetch(`${app.url}/`)

  assert.equal(res.status, 200)
  assert.equal(await res.text(), '<h1>LexiGuide test page</h1>')
})

test('首页地址带查询串时仍返回 index.html', async () => {
  const res = await fetch(`${app.url}/?from=poster`)

  assert.equal(res.status, 200)
  assert.equal(await res.text(), '<h1>LexiGuide test page</h1>')
})

test('静态文件地址带查询串时仍返回该文件', async () => {
  const res = await fetch(`${app.url}/index.html?v=2`)

  assert.equal(res.status, 200)
  assert.equal(await res.text(), '<h1>LexiGuide test page</h1>')
})

test('静态资源按扩展名返回浏览器可用的 Content-Type', async () => {
  await mkdir(join(staticDir, 'assets'), { recursive: true })
  await writeFile(join(staticDir, 'assets', 'app.js'), 'console.log(1)')
  await writeFile(join(staticDir, 'assets', 'style.css'), 'body{}')
  await writeFile(join(staticDir, 'voice.mp3'), 'ID3')

  const page = await fetch(`${app.url}/`)
  assert.match(page.headers.get('content-type'), /^text\/html/)
  // module script 与 stylesheet 都做严格 MIME 检查，类型错了浏览器直接拒绝执行
  const js = await fetch(`${app.url}/assets/app.js`)
  assert.match(js.headers.get('content-type'), /javascript/)
  const css = await fetch(`${app.url}/assets/style.css`)
  assert.match(css.headers.get('content-type'), /^text\/css/)
  const mp3 = await fetch(`${app.url}/voice.mp3`)
  assert.match(mp3.headers.get('content-type'), /^audio\/mpeg/)
})

test('静态路径不能穿越到静态目录之外', async () => {
  // fetch 会先把 /../ 规范化掉，只有原始请求才能模拟真实攻击者
  const status = await new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: '127.0.0.1', port: app.port, path: '/../dist-secret.txt' },
      (res) => {
        res.resume()
        res.on('end', () => resolve(res.statusCode))
      }
    )
    req.on('error', reject)
    req.end()
  })

  assert.equal(status, 404)
})

test('上游连不上时返回 502', async () => {
  const broken = await startAppWith(await deadUpstreamUrl())

  try {
    const res = await fetch(`${broken.url}/api/llm`, { method: 'POST', body: '{}' })
    assert.equal(res.status, 502)
  } finally {
    await broken.close()
  }
})

test('上游连不上时记录日志，日志里不含密钥', async () => {
  const logs = []
  const broken = await startAppWith(await deadUpstreamUrl(), { log: (line) => logs.push(line) })

  try {
    const res = await fetch(`${broken.url}/api/llm`, { method: 'POST', body: '{}' })
    assert.equal(res.status, 502)
    assert.ok(await waitUntil(() => logs.length > 0), '没有记录上游请求失败')
  } finally {
    await broken.close()
  }

  assert.deepEqual(logs, ['上游请求失败：POST /api/llm（ECONNREFUSED）'])
  assert.ok(!logs.join('').includes('test-key'))
})

test('上游返回错误状态时记录日志', async () => {
  const logs = []
  // 坏上游：对每个请求都回 503
  const failing = await serve((req, res) => {
    req.resume()
    res.writeHead(503, { 'content-type': 'application/json' })
    res.end('{"error":"busy"}')
  })
  const failingApp = await startAppWith(failing.url, { log: (line) => logs.push(line) })

  try {
    const res = await fetch(`${failingApp.url}/api/tts`, { method: 'POST', body: '{}' })
    // 错误响应仍原样回传给客户端
    assert.equal(res.status, 503)
    assert.equal(await res.text(), '{"error":"busy"}')
    assert.ok(await waitUntil(() => logs.length > 0), '没有记录上游的错误状态')
  } finally {
    await failingApp.close()
    await failing.close()
  }

  assert.deepEqual(logs, ['上游返回 503：POST /api/tts'])
})

test('上游响应中途断开时客户端请求以错误结束', async () => {
  // 坏上游：响应头已发、body 写一半就断开连接
  const flaky = await serve((req, res) => {
    req.resume()
    res.writeHead(200, { 'content-type': 'application/json' })
    res.write('{"partial":', () => res.socket.destroy())
  })
  const flakyApp = await startAppWith(flaky.url)

  try {
    const res = await fetch(`${flakyApp.url}/api/llm`, {
      method: 'POST',
      body: '{}',
      signal: AbortSignal.timeout(3000),
    })
    // 半截响应不能被当成完整响应：读 body 必须出错；挂住的话会一直等到超时
    const outcome = await res.text().then(
      () => 'ended',
      (e) => (e.name === 'TimeoutError' ? 'hung' : 'error')
    )
    assert.equal(outcome, 'error')
  } finally {
    await flakyApp.close()
    await flaky.close()
  }
})

test('上游响应中途断开时记录日志，日志里不含密钥', async () => {
  const logs = []
  // 坏上游：状态码是正常的 200，但 body 写一半就断开连接
  const flaky = await serve((req, res) => {
    req.resume()
    res.writeHead(200, { 'content-type': 'application/json' })
    res.write('{"partial":', () => res.socket.destroy())
  })
  const flakyApp = await startAppWith(flaky.url, { log: (line) => logs.push(line) })

  try {
    const res = await fetch(`${flakyApp.url}/api/tts`, {
      method: 'POST',
      body: '{}',
      signal: AbortSignal.timeout(3000),
    })
    await res.text().catch(() => {})
    assert.ok(await waitUntil(() => logs.length > 0), '没有记录上游响应中断')
  } finally {
    await flakyApp.close()
    await flaky.close()
  }

  assert.deepEqual(logs, ['上游响应中断：POST /api/tts（ECONNRESET）'])
})

test('上游在客户端上传期间回包并断开时，服务不退出', async () => {
  // 坏上游：立刻回 401 但先不断开，等测试发话再掐断（此时客户端的请求体远未传完）
  let cutOffUpstream = () => {}
  const early = await serve((req, res) => {
    cutOffUpstream = () => req.socket.resetAndDestroy()
    res.writeHead(401, { 'content-type': 'application/json' })
    res.end('{"error":"bad key"}')
  })
  const logs = []
  const earlyApp = await startAppWith(early.url, { log: (line) => logs.push(line) })
  let sock

  try {
    sock = connect(earlyApp.port, '127.0.0.1')
    await new Promise((resolve, reject) => {
      sock.once('connect', resolve)
      sock.once('error', reject)
    })
    // 之后服务器断开时 socket 可能报错，不能让它变成未捕获异常
    sock.on('error', () => {})
    let received = ''
    sock.on('data', (chunk) => (received += chunk))
    // 声明 1 MB 的请求体只发一小段：请求能到达上游，客户端的上传却停在一开始
    sock.write('POST /api/asr HTTP/1.1\r\nHost: x\r\nContent-Length: 1048576\r\n\r\n{"partial":')
    // 等客户端收到完整的 401：说明服务器已经把上游的响应转给了客户端，响应头已发出
    assert.ok(await waitUntil(() => received.includes('bad key')), '客户端没收到完整的 401 响应')

    // 上游在这时断开：转发请求出错，而客户端这边的响应头已经发出去了
    cutOffUpstream()
    // 等服务器处理完这次断开：它会留下一条上游请求失败的日志（在更早的 401 日志之后）
    const failed = '上游请求失败：POST /api/asr（ECONNRESET）'
    assert.ok(await waitUntil(() => logs.includes(failed)), '服务器没有处理上游的断开')
    assert.deepEqual(logs, ['上游返回 401：POST /api/asr', failed])

    // 回归：此时错误处理不能再写响应头，否则抛 ERR_HTTP_HEADERS_SENT，整个进程退出。
    // 响应体要读完再关服务器：没读完的 keep-alive 连接会让 close() 多等几秒
    const page = await fetch(`${earlyApp.url}/`)
    assert.equal(page.status, 200)
    assert.equal(await page.text(), '<h1>LexiGuide test page</h1>')
  } finally {
    sock?.destroy()
    await earlyApp.close()
    await early.close()
  }
})

test('客户端中途断开时关闭到上游的连接', async () => {
  // 上游：收到请求、连接关闭时各通知一次，用来观察服务器有没有把请求撤回
  let onRequestArrived = () => {}
  let onUpstreamClosed = () => {}
  const target = await serve((req, res) => {
    req.socket.on('close', () => onUpstreamClosed())
    req.on('end', () => res.end('{"from":"upstream"}'))
    onRequestArrived()
  })
  const guardedApp = await startAppWith(target.url)

  try {
    const arrived = new Promise((resolve) => (onRequestArrived = resolve))
    const closed = new Promise((resolve) => (onUpstreamClosed = resolve))
    const sock = connect(guardedApp.port, '127.0.0.1')
    await new Promise((resolve) => sock.on('connect', resolve))
    // 声明了 1000 字节的 body 却只发一半：上游会一直等剩下的部分
    sock.write('POST /api/llm HTTP/1.1\r\nHost: x\r\nContent-Length: 1000\r\n\r\n{"partial":')
    // 等请求确实到达上游再断开：过早断开的话请求会在连上上游之前就被撤回，观察不到"关闭"
    await arrived
    sock.destroy()

    // 2 秒内上游没看到连接关闭，说明这条连接被泄漏在上游那一侧
    const outcome = await Promise.race([closed.then(() => 'closed'), later(2000, 'leaked')])
    assert.equal(outcome, 'closed')
  } finally {
    await guardedApp.close()
    await target.close()
  }
})

test('客户端中途断开时不记上游请求失败的日志', async () => {
  let onRequestArrived = () => {}
  const target = await serve((req, res) => {
    req.on('end', () => res.end('{"from":"upstream"}'))
    onRequestArrived()
  })
  const logs = []
  const guardedApp = await startAppWith(target.url, { log: (line) => logs.push(line) })

  try {
    const arrived = new Promise((resolve) => (onRequestArrived = resolve))
    const sock = connect(guardedApp.port, '127.0.0.1')
    await new Promise((resolve) => sock.on('connect', resolve))
    sock.on('error', () => {})
    // 声明了 1000 字节的 body 却只发一半：上游会一直等剩下的部分
    sock.write('POST /api/llm HTTP/1.1\r\nHost: x\r\nContent-Length: 1000\r\n\r\n{"partial":')
    await arrived
    sock.destroy()

    // 服务器撤回上游请求时会触发转发请求的 error：这是客户端取消，不是上游故障
    await later(100)
    assert.deepEqual(logs, [])
  } finally {
    await guardedApp.close()
    await target.close()
  }
})

test('缺少 SILICONFLOW_API_KEY 时拒绝启动', async () => {
  const options = { port: 0, host: '127.0.0.1', staticDir, upstream: upstream.url }

  await assert.rejects(startServer({ ...options, apiKey: '' }), /SILICONFLOW_API_KEY/)
  await assert.rejects(startServer(options), /SILICONFLOW_API_KEY/)
})

test('静态目录不存在时拒绝启动', async () => {
  const options = { port: 0, host: '127.0.0.1', upstream: upstream.url, apiKey: 'test-key' }

  // 路径不存在；路径存在但不是目录
  await assertRefusesToStart({ ...options, staticDir: join(root, 'no-such-dir') }, /静态目录/)
  await assertRefusesToStart({ ...options, staticDir: join(root, 'dist-secret.txt') }, /静态目录/)
})

test('上游地址不是完整的 http(s) 地址时拒绝启动', async () => {
  const options = { port: 0, host: '127.0.0.1', staticDir, apiKey: 'test-key' }

  // 缺协议；协议不支持；完全没给
  await assertRefusesToStart({ ...options, upstream: 'api.siliconflow.cn' }, /UPSTREAM/)
  await assertRefusesToStart({ ...options, upstream: 'ftp://api.siliconflow.cn' }, /UPSTREAM/)
  await assertRefusesToStart({ ...options, upstream: undefined }, /UPSTREAM/)
})
