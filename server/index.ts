import { startApp } from './app.ts'
import { loadConfig } from './config.ts'
import type { ServerConfig } from './config.ts'
import { FileSessionStore } from './store/file-store.ts'
import { SessionService } from './session/service.ts'
import { createTutor } from './tutor/run.ts'
import type { MaterialParser } from './materials/parser.ts'

export async function createRuntime(options: Partial<ServerConfig> & { log?: (value: unknown) => void; materialParser?: MaterialParser } = {}) {
  const config = { ...loadConfig({ UPSTREAM: options.upstream }), ...options }
  const log = options.log ?? (value => console.error(JSON.stringify(value)))
  const tutor = await createTutor(config)
  const store = new FileSessionStore(config.dataDir, { retentionDays: config.retentionDays })
  await store.initialize()
  const staticDir = config.mode === 'development' ? undefined : config.staticDir
  const materials = config.materialOrigin
    ? await (await import('./materials/runtime.ts')).createMaterialRuntime({ ...config, staticDir }, log, options.materialParser)
    : undefined
  const service = new SessionService({ store, tutor, sessionCapMinutes: config.sessionCapMinutes, maxTurns: config.maxTurns, materials: materials?.service, log })
  const reapMaterialSessions = async (materialId?: string) => {
    if (materials) await store.cleanupUnavailableMaterials((owner, source) => materials.service.sessionAvailable(owner, source), materialId)
  }
  if (materials) materials.onDeleted = reapMaterialSessions
  let app: Awaited<ReturnType<typeof startApp>>
  try {
    await store.ensurePrivate(['public', ...(staticDir ? [staticDir] : [])])
    await store.cleanup()
    await reapMaterialSessions()
    app = await startApp({ ...config, service, materials, staticDir, log })
  } catch (error) {
    await materials?.service.close()
    throw error
  }
  const timer = setInterval(() => { void store.cleanup().catch(() => log({ event: 'cleanup_failed' })) }, 86400000)
  timer.unref()
  const materialTimer = materials && setInterval(() => {
    void materials.service.cleanup().then(() => reapMaterialSessions()).catch(() => log({ event: 'material_cleanup_failed' }))
  }, 60000)
  materialTimer?.unref()
  log({ event: 'started', mode: config.apiKey ? 'model' : 'template', tutorModel: config.tutorModel,
    tutorFallbackModels: config.tutorFallbackModels, judgeModel: config.judgeModel, judgeFallbackModels: config.judgeFallbackModels,
    skillCount: tutor.metadata?.skillCount ?? 0 })
  return { ...app, close: async () => {
    clearInterval(timer)
    clearInterval(materialTimer)
    await Promise.all([app.close(), materials?.service.close()])
  } }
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
