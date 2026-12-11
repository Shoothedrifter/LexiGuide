import { startApp } from './app.ts'
import { loadConfig } from './config.ts'
import type { ServerConfig } from './config.ts'
import { FileSessionStore } from './store/file-store.ts'
import { SessionService } from './session/service.ts'
import { createTutor } from './tutor/run.ts'

export async function createRuntime(options: Partial<ServerConfig> & { log?: (value: unknown) => void } = {}) {
  const config = { ...loadConfig({}), ...options }
  const log = options.log ?? (value => console.error(JSON.stringify(value)))
  const tutor = await createTutor(config)
  const store = new FileSessionStore(config.dataDir, { retentionDays: config.retentionDays })
  await store.initialize()
  await store.cleanup()
  const service = new SessionService({ store, tutor, sessionCapMinutes: config.sessionCapMinutes, maxTurns: config.maxTurns, log })
  const app = await startApp({ ...config, service, staticDir: config.mode === 'development' ? undefined : config.staticDir, log })
  const timer = setInterval(() => { void store.cleanup().catch(() => log({ event: 'cleanup_failed' })) }, 86400000)
  timer.unref()
  log({ event: 'started', mode: config.apiKey ? 'model' : 'template', tutorModel: config.tutorModel, judgeModel: config.judgeModel, skillCount: tutor.metadata?.skillCount ?? 0 })
  return { ...app, close: async () => { clearInterval(timer); await app.close() } }
}
export async function main() {
  const app = await createRuntime(loadConfig())
  console.log(`LexiGuide 已启动：http://localhost:${app.port}`)
  if (process.connected && process.send) {
    const address = app.server.address()
    try { process.send({ type: 'lexiguide:ready', port: app.port, host: address && typeof address === 'object' ? address.address : '127.0.0.1' }, () => {}) }
    catch { /* 父启动器可能已经收到停止信号 */ }
  }
  let stopping = false
  const close = () => {
    if (stopping) return
    stopping = true
    const timer = setTimeout(() => process.exit(1), 10000)
    timer.unref()
    void app.close().then(() => { clearTimeout(timer); process.exit(0) })
  }
  process.once('SIGTERM', close)
  process.once('SIGINT', close)
}
