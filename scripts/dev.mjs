import { spawn as nodeSpawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'
import { resolve, join } from 'node:path'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { createServer } from 'node:net'

/** 只返回启动所需配置；密钥仍由后端读取，不能把默认PORT覆盖到.env上。 */
export function getDevSettings(env = process.env, root = process.cwd()) {
  let file = {}
  try { file = parseEnv(readFileSync(join(root, '.env'), 'utf8')) }
  catch (error) { if (error.code !== 'ENOENT') throw new Error('无法读取开发环境配置 .env') }
  if ((env.APP_PROFILE ?? file.APP_PROFILE) === 'pilot') throw new Error('试点须用独立 HTTPS 域名及 build:pilot 产物')
  const value = env.PORT ?? file.PORT ?? '3001'
  const port = Number(value)
  if (value === '' || !Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT 必须是 0–65535 之间的整数')
  return { port, explicitPort: env.PORT !== undefined || file.PORT !== undefined, host: env.HOST ?? file.HOST ?? '0.0.0.0' }
}

// Resolve the one public flag for both processes. Keep other Vite-local
// variables (including credentials) out of the backend environment.
function demoFlag(env, root) {
  let flag = env.VITE_WADE_DEMO
  for (const file of ['.env.development.local', '.env.development', '.env.local', '.env']) {
    if (flag !== undefined) break
    try { flag = parseEnv(readFileSync(join(root, file), 'utf8')).VITE_WADE_DEMO }
    catch (error) { if (error.code !== 'ENOENT') throw error }
  }
  if (flag !== undefined && !['0', '1'].includes(flag)) throw Error('VITE_WADE_DEMO 必须为 0 或 1')
  return flag ?? '0'
}

/** 用实际绑定地址探测；PORT=0先选定非零值，watch重启时端口才不会漂移。 */
export async function chooseBackendPort(preferred = 3001, explicit = false, host = '0.0.0.0') {
  if (!Number.isInteger(preferred) || preferred < 0 || preferred > 65535) throw new Error('PORT 必须是 0–65535 之间的整数')
  const count = explicit || preferred === 0 ? 1 : 50
  for (let offset = 0; offset < count && preferred + offset <= 65535; offset++) {
    const port = preferred + offset
    try {
      return await new Promise((resolvePort, reject) => {
        const probe = createServer()
        probe.once('error', reject)
        probe.listen(port, host, () => {
          const actual = probe.address().port
          probe.close(error => error ? reject(error) : resolvePort(actual))
        })
      })
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw new Error(`后端端口检查失败（${error.code ?? 'UNKNOWN'}）`)
      if (explicit) throw new Error(`后端端口 ${port} 已被占用，请修改 PORT 后重试`)
    }
  }
  throw new Error('未找到可用的后端端口，请通过 PORT 指定空闲端口')
}

/** watch不会因应用启动失败退出，必须等待应用的IPC握手，不能只监听watch进程exit。 */
export async function runDev({ spawn = nodeSpawn, env = process.env, root = process.cwd(), selectPort = chooseBackendPort, startupTimeoutMs = 10000, log = console.log, onExit = code => { process.exitCode = code } } = {}) {
  const settings = getDevSettings(env, root)
  env = { ...env, VITE_WADE_DEMO: demoFlag(env, root) }
  const backendPort = await selectPort(settings.port, settings.explicitPort, settings.host)
  if (backendPort !== settings.port && settings.port !== 0) log(`[LexiGuide] 默认后端端口 ${settings.port} 已被占用，改用 ${backendPort}`)
  const children = []
  let stopped = false
  let frontendStarted = false
  let startupTimer
  let resolveReady, rejectReady
  const ready = new Promise((resolvePort, reject) => { resolveReady = resolvePort; rejectReady = reject })
  // API调用者可只监听onExit；CLI仍会await原始ready取得失败信息。
  void ready.catch(() => {})
  const active = child => child.exitCode === null && !child.signalCode
  const stop = (code = 0) => {
    if (stopped) return
    stopped = true
    clearTimeout(startupTimer)
    rejectReady(new Error(code ? '开发服务启动失败，请检查上方后端错误' : '开发服务已停止'))
    process.off('SIGINT', interrupt); process.off('SIGTERM', terminate)
    for (const child of children) if (active(child)) child.kill('SIGTERM')
    const timer = setTimeout(() => { for (const child of children) if (active(child)) child.kill('SIGKILL') }, 10000)
    timer.unref()
    onExit(code)
  }
  const interrupt = () => stop(), terminate = () => stop()
  const observe = child => {
    children.push(child)
    child.once('error', () => stop(1))
    child.once('exit', code => stop(code ?? 1))
  }
  process.once('SIGINT', interrupt); process.once('SIGTERM', terminate)
  startupTimer = setTimeout(() => {
    log('[LexiGuide] 后端启动超时，已停止开发服务')
    stop(1)
  }, startupTimeoutMs)
  startupTimer.unref()
  try {
    const backend = spawn(process.execPath, ['--env-file-if-exists=.env', 'scripts/start.mjs'], {
      cwd: root, env: { ...env, NODE_ENV: 'development', LEXIGUIDE_WATCH: '1', PORT: String(backendPort), HOST: settings.host }, stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    })
    observe(backend)
    backend.on('message', message => {
      if (stopped || !message || typeof message !== 'object') return
      if (message.type === 'lexiguide:startup-error') { stop(1); return }
      if (message.type !== 'lexiguide:ready') return
      if (message.port !== backendPort) { log('[LexiGuide] 后端端口与代理配置不一致'); stop(1); return }
      clearTimeout(startupTimer)
      if (frontendStarted) return
      frontendStarted = true
      const address = typeof message.host === 'string' ? message.host : settings.host
      const proxyHost = address === '0.0.0.0' ? '127.0.0.1' : address === '::' ? '::1' : address
      try {
        observe(spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { cwd: root,
          env: { ...env, LEXIGUIDE_API_PORT: String(backendPort), LEXIGUIDE_API_HOST: proxyHost }, stdio: 'inherit' }))
        resolveReady(backendPort)
      } catch { stop(1) }
    })
  } catch (error) { stop(1); throw error }
  return { stop, children, ready }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try { const runner = await runDev(); await runner.ready }
  catch (error) { if (process.exitCode !== 0) { console.error(error.message); process.exitCode = 1 } }
}
