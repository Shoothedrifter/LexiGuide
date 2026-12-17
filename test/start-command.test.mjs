import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'

const root = fileURLToPath(new URL('../', import.meta.url))
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
// 从实际 package 脚本取 Node 参数，避免测试长期跑着手工副本。
const command = manifest.scripts.start.split(/\s+/)
assert.equal(command.shift(), 'node')
const startArgs = command.map(value => value === 'scripts/start.mjs' ? join(root, value) : value)
function cleanEnv() {
  const env = { ...process.env }
  for (const name of ['SILICONFLOW_API_KEY','PORT','HOST','UPSTREAM','DATA_DIR','STATIC_DIR','SKILLS_DIR','NODE_ENV','NODE_TEST_CONTEXT','TUTOR_MODEL','JUDGE_MODEL','SESSION_CAP_MINUTES','SESSION_RETENTION_DAYS','MAX_TURNS','TRUST_PROXY','TURN_TIMEOUT_MS']) delete env[name]
  return env
}
async function fixture(t, { built = true } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'lexiguide-command-'))
  if (built) { await mkdir(join(dir, 'dist')); await writeFile(join(dir, 'dist', 'index.html'), '<h1>command fixture</h1>') }
  const children = []
  t.after(async () => {
    for (const proc of children) {
      if (proc.child.exitCode === null && proc.child.signalCode === null) proc.child.kill('SIGTERM')
      const timer = setTimeout(() => {
        if (proc.child.exitCode !== null || proc.child.signalCode !== null) return
        try { process.kill(-proc.child.pid, 'SIGKILL') } catch (error) { if (error.code !== 'ESRCH') throw error }
      }, 5000)
      try { await proc.exit } finally { clearTimeout(timer) }
    }
    await rm(dir, { recursive: true, force: true })
  })
  const launch = (extra = {}) => {
    const child = spawn(process.execPath, startArgs, { cwd: dir, detached: true, env: { ...cleanEnv(), HOST: '127.0.0.1', PORT: '0', NODE_ENV: 'production', DATA_DIR: join(dir, 'data'), STATIC_DIR: join(dir, 'dist'), SKILLS_DIR: join(root, 'skills'), ...extra } })
    let output = '', errors = ''
    child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk })
    child.stderr.setEncoding('utf8').on('data', chunk => { errors += chunk })
    const exit = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })))
    const proc = { child, exit, output: () => output, errors: () => errors }
    children.push(proc)
    return proc
  }
  return { dir, launch }
}
async function ready(proc) {
  const deadline = Date.now() + 5000
  while (Date.now() < deadline) {
    const port = proc.output().match(/已启动：http:\/\/localhost:(\d+)/)?.[1]
    if (port) return `http://127.0.0.1:${port}`
    if (proc.child.exitCode !== null) throw new Error(`启动提前退出：${proc.errors()}`)
    await delay(20)
  }
  throw new Error(`启动未就绪：${proc.errors()}`)
}
async function exited(proc) {
  const timer = setTimeout(() => proc.child.kill('SIGKILL'), 5000)
  try { return await proc.exit } finally { clearTimeout(timer) }
}
async function freePort() {
  const server = createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port
  await new Promise(resolve => server.close(resolve))
  return port
}

test('生产启动缺少dist或index.html时给中文构建提示并退出', async t => {
  const f = await fixture(t, { built: false })
  let proc = f.launch()
  assert.equal((await exited(proc)).code, 1)
  assert.match(proc.errors(), /静态入口不可用.*npm run build/)
  await mkdir(join(f.dir, 'dist'))
  proc = f.launch()
  assert.equal((await exited(proc)).code, 1)
  assert.match(proc.errors(), /静态入口不可用.*npm run build/)
})
test('无密钥模板模式可启动探活和托管静态文件，日志明确说明模式', async t => {
  const f = await fixture(t), proc = f.launch(), url = await ready(proc)
  assert.deepEqual(await (await fetch(`${url}/api/health`)).json(), { ok: true, mode: 'template' })
  assert.equal(await (await fetch(`${url}/?from=command`)).text(), '<h1>command fixture</h1>')
  assert.match(proc.errors(), /"mode":"template"/)
  assert.match(proc.errors(), /"runtime":"python"/)
  assert.match(proc.errors(), /"agent":"langgraph"/)
})
test('实际启动命令读取.env的密钥和PORT，真实模式探活不调用外部API', async t => {
  const f = await fixture(t), port = await freePort()
  await writeFile(join(f.dir, '.env'), `SILICONFLOW_API_KEY=not-a-real-key\nPORT=${port}\n`)
  // 删除进程PORT后，.env才能取得优先权。
  const proc = f.launch({ PORT: undefined })
  const url = await ready(proc)
  assert.equal(new URL(url).port, String(port))
  assert.deepEqual(await (await fetch(`${url}/api/health`)).json(), { ok: true, mode: 'model' })
  assert.match(proc.errors(), /"mode":"model"/)
  assert.ok(!proc.errors().includes('not-a-real-key'))
})
test('端口被占用时给中文失败提示并退出，不留下悬挂进程', async t => {
  const server = createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const f = await fixture(t), proc = f.launch({ PORT: String(server.address().port) })
  assert.equal((await exited(proc)).code, 1)
  assert.match(proc.errors(), /端口.*占用|监听失败/)
})
for (const signal of ['SIGTERM', 'SIGINT']) {
  test(`收到${signal}时正常关闭并以0退出`, async t => {
    const f = await fixture(t), proc = f.launch()
    await ready(proc)
    proc.child.kill(signal)
    assert.deepEqual(await exited(proc), { code: 0, signal: null })
  })
}
