import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

function cleanEnv() {
  const env = { ...process.env }
  for (const key of ['PORT', 'HOST', 'NODE_ENV', 'NODE_TEST_CONTEXT', 'LEXIGUIDE_API_PORT', 'SILICONFLOW_API_KEY', 'UPSTREAM', 'DATA_DIR', 'STATIC_DIR', 'SKILLS_DIR', 'TUTOR_MODEL', 'JUDGE_MODEL', 'SESSION_CAP_MINUTES', 'SESSION_RETENTION_DAYS', 'MAX_TURNS', 'TRUST_PROXY', 'TURN_TIMEOUT_MS']) delete env[key]
  for (const key of ['MATERIAL_ORIGIN', 'MATERIAL_MAX_BYTES', 'MATERIAL_RETENTION_DAYS']) delete env[key]
  return env
}

async function outcomeWithin(proc, milliseconds) {
  let timer
  try { return await Promise.race([proc.exit, new Promise(resolve => { timer = setTimeout(() => resolve({ timedOut: true }), milliseconds) })]) }
  finally { clearTimeout(timer) }
}

function signalOwnedGroup(child, signal) {
  try { process.kill(-child.pid, signal) }
  catch (error) { if (error.code !== 'ESRCH') throw error }
}

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'lexiguide-dev-command-'))
  await Promise.all(['scripts', 'server', 'shared', 'skills', 'prompts'].map(name => cp(join(root, name), join(dir, name), { recursive: true })))
  await writeFile(join(dir, 'package.json'), '{"type":"module"}')
  const viteMarker = join(dir, 'vite-started.json')
  await mkdir(join(dir, 'node_modules', 'vite', 'bin'), { recursive: true })
  await Promise.all(['busboy', 'streamsearch'].map(name => cp(join(root, 'node_modules', name), join(dir, 'node_modules', name), { recursive: true })))
  // 仅记录 Vite 是否真的被启动；不占用用户的 5273，也不安装依赖。
  await writeFile(join(dir, 'node_modules', 'vite', 'bin', 'vite.js'), `
    import { writeFileSync } from 'node:fs'
    let backendReady = false
    try { backendReady = (await fetch('http://127.0.0.1:' + process.env.LEXIGUIDE_API_PORT + '/api/health')).ok } catch {}
    writeFileSync(process.env.DEV_VITE_MARKER, JSON.stringify({ apiPort: process.env.LEXIGUIDE_API_PORT, pid: process.pid, backendReady }))
    process.on('SIGTERM', () => process.exit(0))
    setInterval(() => {}, 1000)
  `)
  const processes = []
  t.after(async () => {
    for (const proc of processes) {
      // 每个被测启动器单独成组，只清理本测试创建的进程与后代。
      signalOwnedGroup(proc.child, 'SIGTERM')
      await outcomeWithin(proc, 1000)
      signalOwnedGroup(proc.child, 'SIGKILL')
      await proc.exit
    }
    await rm(dir, { recursive: true, force: true })
  })
  function launch(extra = {}) {
    const child = spawn(process.execPath, ['scripts/dev.mjs'], {
      cwd: dir, detached: true,
      env: { ...cleanEnv(), HOST: '127.0.0.1', DATA_DIR: join(dir, 'data'), SKILLS_DIR: join(dir, 'skills'), DEV_VITE_MARKER: viteMarker, ...extra },
    })
    let output = ''
    child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk })
    child.stderr.setEncoding('utf8').on('data', chunk => { output += chunk })
    const exit = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })))
    const proc = { child, exit, output: () => output }
    processes.push(proc)
    return proc
  }
  return { dir, viteMarker, launch }
}

async function occupy(t) {
  const server = createServer()
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
  t.after(() => new Promise(resolve => server.close(resolve)))
  return server.address().port
}

async function freePort() {
  const server = createServer()
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
  const port = server.address().port
  await new Promise(resolve => server.close(resolve))
  return port
}

async function markerWithin(path, milliseconds) {
  const deadline = Date.now() + milliseconds
  while (Date.now() < deadline) {
    if (existsSync(path)) return JSON.parse(await readFile(path, 'utf8'))
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  throw new Error('Vite 测试进程未启动')
}

test('显式 PORT 被占用时开发命令非零退出，不能先启动 Vite 或留下 watch 等待', async t => {
  const port = await occupy(t)
  const f = await fixture(t), proc = f.launch({ PORT: String(port) })
  const result = await outcomeWithin(proc, 5000)
  assert.equal(result.timedOut, undefined, `开发启动器在后端失败后没有退出：${proc.output()}`)
  assert.notEqual(result.code, 0)
  assert.match(proc.output(), /端口.*占用|监听失败/)
  assert.equal(existsSync(f.viteMarker), false, '后端未就绪前不能启动 Vite')
})

test('技能目录错误导致后端初始化失败时开发命令退出且不启动 Vite', async t => {
  const f = await fixture(t), proc = f.launch({ PORT: '0', SKILLS_DIR: join(f.dir, 'missing-skills') })
  const result = await outcomeWithin(proc, 5000)
  assert.equal(result.timedOut, undefined, `初始化失败后仍留下 watch 等待：${proc.output()}`)
  assert.notEqual(result.code, 0)
  assert.equal(existsSync(f.viteMarker), false, '初始化失败不应留下前端进程')
})

test('.env 中的显式 PORT 同样不能被默认值覆盖或忽略冲突', async t => {
  const port = await occupy(t)
  const f = await fixture(t)
  await writeFile(join(f.dir, '.env'), `PORT=${port}\nSILICONFLOW_API_KEY=dev-command-test-only\n`)
  const proc = f.launch()
  const result = await outcomeWithin(proc, 5000)
  assert.equal(result.timedOut, undefined, `没有正确处理 .env 端口冲突：${proc.output()}`)
  assert.notEqual(result.code, 0)
  assert.equal(existsSync(f.viteMarker), false)
  assert.equal(proc.output().includes('dev-command-test-only'), false, '诊断不得打印密钥')
})

test('真实后端就绪后才启动 Vite，端口一致且材料入口默认启用', async t => {
  const port = await freePort()
  const f = await fixture(t), proc = f.launch({ PORT: String(port), SILICONFLOW_API_KEY: '' })
  const marker = await markerWithin(f.viteMarker, 5000)
  assert.equal(marker.apiPort, String(port))
  assert.equal(marker.backendReady, true, `Vite 在后端可用前启动：${proc.output()}`)
  const backend = `http://127.0.0.1:${port}`
  assert.deepEqual(await (await fetch(`${backend}/api/health`)).json(), { ok: true, mode: 'template', materials: true })
  const headers = { 'X-LexiGuide-Client': 'web', Origin: 'http://localhost:5273' }
  const access = await fetch(`${backend}/api/materials/access`, { method: 'POST', headers })
  assert.equal(access.status, 200)
  const cookie = access.headers.get('set-cookie')
  assert.ok(cookie)
  const foreign = await fetch(`${backend}/api/materials/access`, {
    method: 'POST', headers: { ...headers, Origin: 'http://localhost:5274' },
  })
  assert.equal(foreign.status, 403)
  assert.equal(proc.child.exitCode, null)
  proc.child.kill('SIGTERM')
  const result = await outcomeWithin(proc, 5000)
  assert.equal(result.timedOut, undefined, '正常开发进程收到 SIGTERM 后必须结束')
  assert.equal(result.code, 0)
})

test('默认端口被占用时选择后续空闲端口，显式端口则拒绝', async t => {
  const { chooseBackendPort } = await import('../scripts/dev.mjs')
  let port = await occupy(t)
  // 给“从偏好端口向后找”留出空间，不依赖系统随机端口总在上界以下。
  while (port > 65000) port = await occupy(t)
  const selected = await chooseBackendPort(port, false, '127.0.0.1')
  assert.ok(selected > port && selected <= Math.min(port + 50, 65535))
  await assert.rejects(chooseBackendPort(port, true, '127.0.0.1'), /端口.*占用|监听失败/)
})

test('PORT=0 先确定非零实际端口且不占住探测 socket', async t => {
  const { chooseBackendPort } = await import('../scripts/dev.mjs')
  const selected = await chooseBackendPort(0, true, '127.0.0.1')
  assert.ok(Number.isInteger(selected) && selected > 0 && selected <= 65535)
  const server = createServer()
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(selected, '127.0.0.1', resolve) })
  t.after(() => new Promise(resolve => server.close(resolve)))
})

test('读取 .env PORT/HOST 且尊重进程优先级，不暴露其他配置', async t => {
  const { getDevSettings } = await import('../scripts/dev.mjs')
  const dir = await mkdtemp(join(tmpdir(), 'lexiguide-dev-settings-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeFile(join(dir, '.env'), 'PORT=4321\nHOST=127.0.0.1\nSILICONFLOW_API_KEY=settings-test-only\n')
  assert.deepEqual(getDevSettings({}, dir), { port: 4321, explicitPort: true, host: '127.0.0.1' })
  assert.deepEqual(getDevSettings({ PORT: '5432', HOST: '0.0.0.0' }, dir), { port: 5432, explicitPort: true, host: '0.0.0.0' })
  assert.equal(JSON.stringify(getDevSettings({}, dir)).includes('settings-test-only'), false)
})

test('没有显式配置时开发后端默认使用3001', async t => {
  const { getDevSettings } = await import('../scripts/dev.mjs')
  const dir = await mkdtemp(join(tmpdir(), 'lexiguide-dev-default-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  assert.deepEqual(getDevSettings({}, dir), { port: 3001, explicitPort: false, host: '0.0.0.0' })
})
