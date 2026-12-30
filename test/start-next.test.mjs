import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appendFile, cp, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'

const root = fileURLToPath(new URL('../', import.meta.url))

test('真实Python无密钥持久化，修改.py后保持端口与会话，再优雅关闭全部进程', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'lexiguide-runtime-'))
  await Promise.all(['scripts', 'backend', 'shared', 'skills', 'prompts'].map(name => cp(join(root, name), join(dir, name), { recursive: true })))
  const env = { ...process.env, NODE_ENV: 'development', HOST: '127.0.0.1', PORT: '0',
    SILICONFLOW_API_KEY: '', DATA_DIR: join(dir, 'data'), SKILLS_DIR: join(dir, 'skills'),
    MATERIAL_MODEL_ENABLED: '0', MATERIAL_ORIGIN: 'http://localhost:5273',
    LEXIGUIDE_PYTHON: join(root, '.venv', 'bin', 'python'), LEXIGUIDE_WATCH: '1' }
  delete env.NODE_TEST_CONTEXT
  const child = spawn(process.execPath, [join(dir, 'scripts', 'start.mjs')], {
    cwd: dir, env, detached: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] })
  let output = ''
  child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk })
  child.stderr.setEncoding('utf8').on('data', chunk => { output += chunk })
  const messages = []
  child.on('message', message => { if (message?.type === 'lexiguide:ready') messages.push(message) })
  const exit = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })))
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM')
      await Promise.race([exit, delay(3000)])
      if (child.exitCode === null && child.signalCode === null) process.kill(-child.pid, 'SIGKILL')
    }
    await exit
    await rm(dir, { recursive: true, force: true })
  })
  async function readyAfter(count) {
    const deadline = Date.now() + 10000
    while (Date.now() < deadline) {
      if (messages.length > count) return messages[count]
      if (child.exitCode !== null) throw new Error(`Python 服务提前退出：${output}`)
      await delay(20)
    }
    throw new Error(`未收到 Python 监听回执：${output}`)
  }
  const first = await readyAfter(0)
  const url = `http://127.0.0.1:${first.port}`
  assert.deepEqual(await (await fetch(`${url}/api/health`)).json(), { ok: true, mode: 'template', materials: true })
  const body = { requestId: randomUUID(), studentRef: 'stu-test', goalType: 'reading', goalText: 'Understand the story', taskId: 'reading-01', confidenceBefore: 3 }
  const res = await fetch(`${url}/api/sessions`, { method: 'POST', headers: { 'X-LexiGuide-Client': 'web', 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  assert.equal(res.status, 200, await res.clone().text())
  const data = await res.json()
  assert.equal(data.session.source, 'fallback')
  assert.equal(data.session.version, 1)
  const persisted = JSON.parse(await readFile(join(dir, 'data', 'sessions', `${data.session.sessionId}.json`), 'utf8'))
  assert.equal(persisted.sessionId, data.session.sessionId)
  await appendFile(join(dir, 'backend', 'lexiguide', 'state.py'), '\n# Runtime reload integration test\n')
  const second = await readyAfter(1)
  assert.equal(second.port, first.port)
  assert.notEqual(second.pid, first.pid)
  assert.throws(() => process.kill(first.pid, 0), { code: 'ESRCH' })
  const resumed = await fetch(`${url}/api/sessions/${data.session.sessionId}`, { headers: { 'X-LexiGuide-Client': 'web' } })
  assert.equal(resumed.status, 200)
  assert.equal((await resumed.json()).session.version, 1)
  child.kill('SIGTERM')
  assert.deepEqual(await Promise.race([exit, delay(5000).then(() => ({ timedOut: true }))]), { code: 0, signal: null }, output)
  assert.throws(() => process.kill(second.pid, 0), { code: 'ESRCH' })
  await assert.rejects(fetch(`${url}/api/health`))
})
