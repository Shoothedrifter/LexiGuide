import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { runDev } from '../scripts/dev.mjs'

class FakeChild extends EventEmitter {
  exitCode = null
  kills = []
  kill(signal) { this.kills.push(signal); return true }
  exit(code) { this.exitCode = code; this.emit('exit', code) }
}
async function fixture({ ready = true, timeout = 10000 } = {}) {
  const spawned = [], codes = []
  const runner = await runDev({ env: { PORT: '3456' }, root: '/fixture', selectPort: async port => port, startupTimeoutMs: timeout, log: () => {}, spawn: (exe, args, options) => { const child = new FakeChild(); spawned.push({ exe, args, options, child }); return child }, onExit: code => codes.push(code) })
  if (ready) spawned[0].child.emit('message', { type: 'lexiguide:ready', port: 3456, host: '127.0.0.1' })
  return { runner, spawned, codes }
}
test('后端ready之前不启动Vite，忽略watch内部消息和重复ready', async () => {
  const f = await fixture({ ready: false })
  try {
    assert.equal(f.spawned.length, 1)
    assert.deepEqual(f.spawned[0].options.stdio, ['inherit', 'inherit', 'inherit', 'ipc'])
    f.spawned[0].child.emit('message', { type: 'watch:require' })
    assert.equal(f.spawned.length, 1)
    f.spawned[0].child.emit('message', { type: 'lexiguide:ready', port: 3456, host: '127.0.0.1' })
    assert.equal(f.spawned.length, 2)
    f.spawned[0].child.emit('message', { type: 'lexiguide:ready', port: 3456, host: '127.0.0.1' })
    assert.equal(f.spawned.length, 2)
  } finally { f.runner.stop() }
})
test('开发启动将同一后端端口传给Python监督器和Vite，监督器负责Python文件监测', async () => {
  const f = await fixture()
  assert.equal(f.spawned.length, 2)
  assert.equal(f.spawned[0].options.env.NODE_ENV, 'development')
  assert.equal(f.spawned[0].options.env.PORT, '3456')
  assert.equal(f.spawned[1].options.env.LEXIGUIDE_API_PORT, '3456')
  assert.equal(f.spawned[0].options.cwd, '/fixture')
  assert.equal(f.spawned[0].options.env.LEXIGUIDE_WATCH, '1')
  assert.ok(!f.spawned[0].args.includes('--watch'))
  f.runner.stop()
})
for (const index of [0, 1]) {
  test(`子进程${index}退出时收尾另一个，并只报告一次退出码`, async () => {
    const f = await fixture()
    f.spawned[index].child.exit(7)
    assert.deepEqual(f.spawned[1-index].child.kills, ['SIGTERM'])
    assert.deepEqual(f.codes, [7])
    f.spawned[1-index].child.exit(0)
    f.runner.stop()
    assert.deepEqual(f.codes, [7])
  })
}
test('异步spawn错误终止两子进程并报告失败', async () => {
  const f = await fixture()
  f.spawned[0].child.emit('error', new Error('spawn failed'))
  assert.deepEqual(f.spawned.map(value => value.child.kills), [['SIGTERM'], ['SIGTERM']])
  assert.deepEqual(f.codes, [1])
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  test(`${signal}同时结束子进程并移除信号监听器`, async () => {
    const before = process.listenerCount(signal)
    const f = await fixture()
    assert.equal(process.listenerCount(signal), before + 1)
    process.emit(signal)
    assert.deepEqual(f.spawned.map(value => value.child.kills), [['SIGTERM'], ['SIGTERM']])
    assert.deepEqual(f.codes, [0])
    assert.equal(process.listenerCount(signal), before)
  })
}
test('watch进程未退出但应用报告启动失败时立即收尾', async () => {
  const f = await fixture({ ready: false })
  try {
    f.spawned[0].child.emit('message', { type: 'lexiguide:startup-error', message: '监听失败' })
    assert.deepEqual(f.codes, [1])
    assert.equal(f.spawned.length, 1)
    assert.deepEqual(f.spawned[0].child.kills, ['SIGTERM'])
  } finally { f.runner.stop() }
})
test('停止后的迟到ready不会重新启动Vite', async () => {
  const f = await fixture({ ready: false })
  f.runner.stop()
  f.spawned[0].child.emit('message', { type: 'lexiguide:ready', port: 3456, host: '127.0.0.1' })
  assert.equal(f.spawned.length, 1)
  assert.deepEqual(f.codes, [0])
})
test('没有启动握手时到期退出，不永久等待文件变化', async () => {
  const f = await fixture({ ready: false, timeout: 10 })
  try {
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.deepEqual(f.codes, [1])
    assert.equal(f.spawned.length, 1)
  } finally { f.runner.stop() }
})

test('Wade 演示的开发后端与 Vite 共用本地模式开关', async t => {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const root = await mkdtemp(join(tmpdir(), 'wade-dev-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await writeFile(join(root, '.env.development.local'), 'VITE_WADE_DEMO=1\n')
  const spawned = []
  const runner = await runDev({ root, env: {}, selectPort: async () => 3456, onExit: () => {},
    spawn: (_exe, _args, options) => {
      const child = new FakeChild()
      spawned.push({ child, env: options.env })
      return child
    } })
  t.after(() => runner.stop())
  spawned[0].child.emit('message', { type: 'lexiguide:ready', port: 3456, host: '127.0.0.1' })
  await runner.ready
  assert.deepEqual(spawned.map(({ env }) => env.VITE_WADE_DEMO), ['1', '1'])
})
