/**
 * 启动命令测试（端到端）
 *
 * 以子进程方式运行 server.mjs，命令行与 package.json 的 "start" 脚本一致。
 * 验证启动命令这一层的职责：读 .env、监听 PORT、托管 ./dist、配置不全时失败退出并提示。
 * 上游用本地假服务替代硅基流动（外部服务）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { createServer as createTlsServer } from 'node:https'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

/** 与 package.json 的 "start" 脚本保持一致 */
const START_ARGS = ['--env-file-if-exists=.env', fileURLToPath(new URL('../server.mjs', import.meta.url))]
/** .env 里写的假密钥：上游收到它即证明密钥来自 .env 而不是进程环境 */
const DOTENV_KEY = 'from-dotenv-file'

/** 不继承宿主环境里与本服务器有关的变量，启动结果只取决于测试传入的值 */
function cleanEnv() {
  const env = { ...process.env }
  for (const name of ['SILICONFLOW_API_KEY', 'PORT', 'UPSTREAM', 'NODE_EXTRA_CA_CERTS']) delete env[name]
  return env
}

/** 占用再释放一个端口，得到当前空闲的端口号 */
async function freePort() {
  const server = createServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  await new Promise((resolve) => server.close(resolve))
  return port
}

/** 假上游的请求处理：记录路径与请求头，固定返回 status + JSON */
function upstreamHandler(received, status = 200) {
  return (req, res) => {
    req.resume()
    received.push({ url: req.url, headers: req.headers })
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end('{"from":"upstream"}')
  }
}

/** 断开所有连接后关闭服务器 */
function forceClose(server) {
  server.closeAllConnections()
  return new Promise((resolve) => server.close(resolve))
}

/** http 假上游，返回 { url, received, close }；status 指定固定返回的状态码 */
async function startUpstream({ status } = {}) {
  const received = []
  const server = createServer(upstreamHandler(received, status))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { received, url: `http://127.0.0.1:${server.address().port}`, close: () => forceClose(server) }
}

/**
 * https 假上游，返回 { url, received, cert, close }。
 * 自签名证书用 openssl 现场生成到 dir，私钥只在本机临时目录里存活。
 */
async function startTlsUpstream(dir) {
  const cert = join(dir, 'upstream-cert.pem')
  const key = join(dir, 'upstream-key.pem')
  await execFileAsync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
    '-keyout', key, '-out', cert, '-days', '2',
    '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1',
  ])
  const received = []
  const server = createTlsServer({ key: await readFile(key), cert: await readFile(cert) }, upstreamHandler(received))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return { received, cert, url: `https://127.0.0.1:${server.address().port}`, close: () => forceClose(server) }
}

/** 可启动的项目目录：dist/index.html + .env（假密钥） */
async function makeProject() {
  const dir = await mkdtemp(join(tmpdir(), 'lexiguide-start-'))
  await mkdir(join(dir, 'dist'))
  await writeFile(join(dir, 'dist', 'index.html'), '<h1>built page</h1>')
  await writeFile(join(dir, '.env'), `SILICONFLOW_API_KEY=${DOTENV_KEY}\n`)
  return dir
}

/** 按 "start" 脚本的命令行启动服务器，返回 { child, output, errors, exit } */
function launch(cwd, env = {}) {
  const child = spawn(process.execPath, START_ARGS, { cwd, env: { ...cleanEnv(), ...env } })
  let output = ''
  let errors = ''
  child.stdout.setEncoding('utf8').on('data', (chunk) => (output += chunk))
  child.stderr.setEncoding('utf8').on('data', (chunk) => ((errors += chunk), (output += chunk)))
  return {
    child,
    output: () => output,
    /** 只取 stderr：服务器把错误日志写到这里 */
    errors: () => errors,
    /** 等进程退出并返回退出码；5 秒内不退出则强杀（此时退出码为 null） */
    exit: () =>
      new Promise((resolve) => {
        // 被信号杀死时 exitCode 仍是 null，要同时看 signalCode 才知道进程已经结束
        if (child.exitCode !== null || child.signalCode !== null) return resolve(child.exitCode)
        const timer = setTimeout(() => child.kill('SIGKILL'), 5000)
        child.once('exit', (code) => {
          clearTimeout(timer)
          resolve(code)
        })
      }),
  }
}

/** 轮询直到 url 可访问；进程提前退出或超时则报错，并带上它已输出的内容 */
async function waitForServer(proc, url, timeout = 10000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (proc.child.exitCode !== null) {
      throw new Error(`服务器提前退出（code ${proc.child.exitCode}）：\n${proc.output()}`)
    }
    if (await fetch(url).then(() => true, () => false)) return
    await delay(50)
  }
  throw new Error(`服务器 ${timeout}ms 内未就绪：\n${proc.output()}`)
}

test('缺少 SILICONFLOW_API_KEY 时启动失败并提示', async () => {
  // 没有 .env、进程环境里也没有密钥
  const dir = await mkdtemp(join(tmpdir(), 'lexiguide-start-'))
  try {
    const proc = launch(dir)

    assert.equal(await proc.exit(), 1)
    assert.match(proc.output(), /SILICONFLOW_API_KEY/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('有密钥但没有 dist/ 时启动失败并提示先构建', async () => {
  // 只有 .env、没有 dist/：忘了 npm run build 就 npm start 的情形
  const dir = await mkdtemp(join(tmpdir(), 'lexiguide-start-'))
  await writeFile(join(dir, '.env'), `SILICONFLOW_API_KEY=${DOTENV_KEY}\n`)
  const port = await freePort()
  try {
    const proc = launch(dir, { PORT: String(port) })

    assert.equal(await proc.exit(), 1, proc.output())
    assert.match(proc.output(), /npm run build/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('启动命令读取 .env、监听 PORT 并托管 ./dist', async () => {
  const dir = await makeProject()
  const upstream = await startUpstream()
  const port = await freePort()
  const proc = launch(dir, { PORT: String(port), UPSTREAM: upstream.url })
  try {
    const url = `http://127.0.0.1:${port}`
    await waitForServer(proc, `${url}/`)

    const page = await fetch(url)
    assert.equal(await page.text(), '<h1>built page</h1>')
    await fetch(`${url}/api/llm`, { method: 'POST', body: '{}' })
    assert.equal(upstream.received[0]?.headers.authorization, `Bearer ${DOTENV_KEY}`)
  } finally {
    proc.child.kill('SIGTERM')
    await proc.exit()
    await upstream.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('上游返回错误状态时在 stderr 记录日志', async () => {
  const dir = await makeProject()
  // 上游对每个请求都回 503：平时前端会静默退回 Mock，运维这边只能靠日志发现
  const upstream = await startUpstream({ status: 503 })
  const port = await freePort()
  const proc = launch(dir, { PORT: String(port), UPSTREAM: upstream.url })
  try {
    const url = `http://127.0.0.1:${port}`
    await waitForServer(proc, `${url}/`)

    const res = await fetch(`${url}/api/tts`, { method: 'POST', body: '{}' })
    assert.equal(res.status, 503)
    // 日志经管道从子进程传来，可能比 HTTP 响应晚到：轮询等待
    const deadline = Date.now() + 3000
    while (!proc.errors().includes('上游返回 503：POST /api/tts') && Date.now() < deadline) {
      await delay(20)
    }
    assert.match(proc.errors(), /上游返回 503：POST \/api\/tts/)
    // 日志里不能出现密钥
    assert.ok(!proc.errors().includes(DOTENV_KEY))
  } finally {
    proc.child.kill('SIGTERM')
    await proc.exit()
    await upstream.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('收到 SIGTERM 时正常关闭并以 0 退出', async () => {
  const dir = await makeProject()
  const port = await freePort()
  const proc = launch(dir, { PORT: String(port) })
  try {
    await waitForServer(proc, `http://127.0.0.1:${port}/`)
    proc.child.kill('SIGTERM')

    assert.equal(await proc.exit(), 0, proc.output())
  } finally {
    // 断言失败时别留下进程
    proc.child.kill('SIGKILL')
    await proc.exit()
    await rm(dir, { recursive: true, force: true })
  }
})

test('上游是 https 地址时经 TLS 连接', async () => {
  const dir = await makeProject()
  const upstream = await startTlsUpstream(dir)
  const port = await freePort()
  // 服务器在独立进程里运行：用 NODE_EXTRA_CA_CERTS 让它信任现场生成的测试证书（生产用公信 CA，不需要）
  const proc = launch(dir, {
    PORT: String(port),
    UPSTREAM: upstream.url,
    NODE_EXTRA_CA_CERTS: upstream.cert,
  })
  try {
    const url = `http://127.0.0.1:${port}`
    await waitForServer(proc, `${url}/`)

    const res = await fetch(`${url}/api/llm`, { method: 'POST', body: '{}' })
    assert.equal(res.status, 200)
    assert.equal(upstream.received[0]?.headers.authorization, `Bearer ${DOTENV_KEY}`)
  } finally {
    proc.child.kill('SIGKILL')
    await proc.exit()
    await upstream.close()
    await rm(dir, { recursive: true, force: true })
  }
})
