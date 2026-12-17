/** Node 只监督 Python 生命周期；所有 API、Agent 与持久化逻辑都在 Python。 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, realpathSync, watch } from 'node:fs'
import { delimiter, join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

export function findPython(env = process.env, projectRoot = root) {
  return env.LEXIGUIDE_PYTHON || join(projectRoot, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')
}

function send(message) {
  if (process.connected && process.send) {
    try { process.send(message, () => {}) } catch { /* 父启动器可能正在关闭 */ }
  }
}

export async function runBackend() {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 18)) {
    console.error('LexiGuide 需要 Node 22.18 或更新版本')
    send({ type: 'lexiguide:startup-error' })
    return 1
  }
  const python = findPython()
  if (!existsSync(python)) {
    console.error('Python 环境不可用，请先在项目根目录运行 uv sync --group dev')
    send({ type: 'lexiguide:startup-error' })
    return 1
  }
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1',
    PYTHONUNBUFFERED: '1', PYTHONPATH: [join(root, 'backend'), process.env.PYTHONPATH].filter(Boolean).join(delimiter) }
  delete env.NODE_CHANNEL_FD
  delete env.NODE_CHANNEL_SERIALIZATION_MODE
  return await new Promise(resolve => {
    let resolved = false, stopping = false, restarting = false
    let child, forceTimer, debounceTimer
    const watchers = []
    const stopWatching = () => {
      clearTimeout(debounceTimer)
      for (const watcher of watchers) watcher.close()
    }
    const stopChild = () => {
      if (!child || child.exitCode !== null || child.signalCode !== null) return
      child.kill('SIGTERM')
      clearTimeout(forceTimer)
      const current = child
      forceTimer = setTimeout(() => current.kill('SIGKILL'), 10000)
      forceTimer.unref()
    }
    const stop = () => {
      if (stopping) return
      stopping = true
      stopWatching()
      if (child) stopChild()
      else finish(0)
    }
    const finish = code => {
      if (resolved) return
      resolved = true
      clearTimeout(forceTimer)
      stopWatching()
      process.off('SIGTERM', stop)
      process.off('SIGINT', stop)
      process.off('disconnect', stop)
      if (process.connected) process.disconnect()
      resolve(code)
    }
    const launch = () => {
      const nonce = randomUUID()
      const prefix = `LEXIGUIDE_READY:${nonce}:`
      let ready = false
      const current = spawn(python, ['-m', 'lexiguide'], { cwd: process.cwd(),
        env: { ...env, LEXIGUIDE_READY_NONCE: nonce }, stdio: ['inherit', 'pipe', 'inherit'] })
      child = current
      const lines = createInterface({ input: current.stdout })
      lines.on('line', line => {
        if (!line.startsWith(prefix)) { process.stdout.write(`${line}\n`); return }
        try {
          const message = JSON.parse(line.slice(prefix.length))
          if (ready || stopping || restarting || !Number.isInteger(message.port) || message.port < 1 || message.port > 65535 || typeof message.host !== 'string') return
          ready = true
          // PORT=0 is selected once, so subsequent Python reloads keep the proxy.
          env.PORT = String(message.port)
          console.log(`LexiGuide 已启动：http://localhost:${message.port}`)
          send({ type: 'lexiguide:ready', port: message.port, host: message.host, pid: current.pid })
        } catch { /* 就绪标记还须通过本次随机 nonce 与结构校验 */ }
      })
      current.once('error', () => {
        console.error('无法启动 Python 后端，请检查 .venv 并运行 uv sync --group dev')
        send({ type: 'lexiguide:startup-error' })
        finish(1)
      })
      current.once('close', (code, signal) => {
        lines.close()
        clearTimeout(forceTimer)
        child = undefined
        if (resolved) return
        if (restarting && !stopping) {
          restarting = false
          launch()
          return
        }
        if (!ready && !stopping) send({ type: 'lexiguide:startup-error' })
        finish(code === 0 || (code === null && stopping && signal === 'SIGTERM') ? 0 : 1)
      })
    }
    process.once('SIGTERM', stop)
    process.once('SIGINT', stop)
    process.once('disconnect', stop)
    if (env.LEXIGUIDE_WATCH === '1') {
      try {
        for (const directory of ['backend', 'skills', 'prompts']) {
          const path = join(root, directory)
          if (!existsSync(path)) continue
          const watcher = watch(path, { recursive: true }, (_event, filename) => {
            if (stopping || !filename || !(directory === 'backend' ? filename.endsWith('.py') : filename.endsWith('.md'))) return
            clearTimeout(debounceTimer)
            debounceTimer = setTimeout(() => {
              if (stopping || restarting) return
              restarting = true
              console.log('[LexiGuide] 文件已更新，正在重启 Python 后端')
              stopChild()
            }, 120)
          })
          watcher.on('error', () => {
            console.error('开发文件监测失败，请重新运行 npm run dev')
            send({ type: 'lexiguide:startup-error' })
            stop()
          })
          watchers.push(watcher)
        }
      } catch {
        console.error('无法初始化开发文件监测，请检查项目目录权限')
        send({ type: 'lexiguide:startup-error' })
        finish(1)
        return
      }
    }
    launch()
  })
}

if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  process.exitCode = await runBackend()
}
