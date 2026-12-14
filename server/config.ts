import { resolve } from 'node:path'

export const DEFAULT_MATERIAL_TUTOR_MODEL = 'Qwen/Qwen3-30B-A3B-Instruct-2507'
export const DEFAULT_TUTOR_MODEL = 'Qwen/Qwen3.8-27B'
export const DEFAULT_JUDGE_MODEL = 'deepseek-ai/DeepSeek-V4.1-Flash'
const legacyModel = 'zai-org/GLM-5.3-Flash'
export const DEFAULT_MODEL_ATTEMPT_TIMEOUT_MS = 3500

export interface ServerConfig {
  mode: 'development' | 'production'
  port: number
  host: string
  upstream: string
  apiKey?: string
  staticDir?: string
  dataDir: string
  skillsDir: string
  tutorModel: string
  judgeModel: string
  materialTutorModel: string
  tutorFallbackModels: string[]
  judgeFallbackModels: string[]
  materialTutorFallbackModels: string[]
  modelAttemptTimeoutMs: number
  sessionCapMinutes: number
  retentionDays: number
  maxTurns: number
  trustProxy: boolean
  turnTimeoutMs: number
  materialOrigin?: string
  materialMaxBytes: number
  materialRetentionDays: number
  allowMaterialModel: boolean
  tesseractPath: string
}

export function normalizeMaterialOrigin(value: string): string {
  const url = new URL(value)
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.origin === 'null' || url.pathname !== '/' || url.search || url.hash || url.username || url.password
    || !(url.protocol === 'https:' || (url.protocol === 'http:' && loopback))) throw new Error('origin')
  return url.origin
}
/** 所有可配数值启动时验证，避免第一条请求才暴露配置错误。 */
export function loadConfig(env: Record<string, string | undefined> = process.env): ServerConfig {
  const integer = (name: string, fallback: number, min: number, max = Number.MAX_SAFE_INTEGER) => {
    const value = env[name] === undefined ? fallback : Number(env[name])
    if (!Number.isSafeInteger(value) || value < min || value > max || env[name] === '') throw new Error(`${name} 必须是 ${min}–${max} 之间的整数`)
    return value
  }
  const upstream = env.UPSTREAM ?? 'https://api.siliconflow.cn'
  try {
    const url = new URL(upstream)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('URL')
  } catch { throw new Error('UPSTREAM 必须是完整且不含凭据/查询串的 http(s) 地址') }
  const siliconFlow = ['api.siliconflow.cn', 'api.siliconflow.com'].includes(new URL(upstream).hostname)
  const tutorModel = env.TUTOR_MODEL?.trim() || (siliconFlow ? DEFAULT_TUTOR_MODEL : legacyModel)
  const judgeModel = env.JUDGE_MODEL?.trim() || (siliconFlow ? DEFAULT_JUDGE_MODEL : legacyModel)
  const materialTutorModel = env.MATERIAL_TUTOR_MODEL?.trim() || DEFAULT_MATERIAL_TUTOR_MODEL
  const fallbackModels = (name: string, primary: string, defaults: readonly string[]) => {
    const raw = env[name]
    const models = raw === undefined ? (siliconFlow ? defaults : []) : raw.trim() ? raw.split(',').map(id => id.trim()) : []
    if (models.length > 3 || models.some(id => !id || id.length > 128 || /[\s\p{Cc}]/u.test(id))) {
      throw new Error(`${name} 须为最多 3 个逗号分隔的模型 ID`)
    }
    return [...new Set(models)].filter(id => id !== primary)
  }
  if (env.TRUST_PROXY !== undefined && !['0','1'].includes(env.TRUST_PROXY)) throw new Error('TRUST_PROXY 必须是 0 或 1')
  const mode = env.NODE_ENV === 'development' ? 'development' : 'production'
  let materialOrigin = mode === 'development' ? 'http://localhost:5273' : undefined
  if (env.MATERIAL_ORIGIN !== undefined) {
    try { materialOrigin = normalizeMaterialOrigin(env.MATERIAL_ORIGIN) }
    catch { throw new Error('MATERIAL_ORIGIN 必须是 HTTPS 来源或本机回环 HTTP 来源') }
  }
  const tesseractPath = env.TESSERACT_PATH?.trim() || 'tesseract'
  if (env.MATERIAL_MODEL_ENABLED !== undefined && !['0', '1'].includes(env.MATERIAL_MODEL_ENABLED)) {
    throw new Error('MATERIAL_MODEL_ENABLED 必须是 0 或 1')
  }
  return {
    mode,
    port: integer('PORT', 3001, 0, 65535),
    host: env.HOST ?? '0.0.0.0',
    upstream,
    apiKey: env.SILICONFLOW_API_KEY?.trim() || undefined,
    staticDir: mode === 'development' ? undefined : resolve(env.STATIC_DIR ?? 'dist'),
    dataDir: resolve(env.DATA_DIR ?? 'data'),
    skillsDir: resolve(env.SKILLS_DIR ?? 'skills'),
    tutorModel,
    judgeModel,
    materialTutorModel,
    tutorFallbackModels: fallbackModels('TUTOR_FALLBACK_MODELS', tutorModel, [DEFAULT_JUDGE_MODEL, DEFAULT_TUTOR_MODEL]),
    judgeFallbackModels: fallbackModels('JUDGE_FALLBACK_MODELS', judgeModel, []),
    materialTutorFallbackModels: fallbackModels('MATERIAL_TUTOR_FALLBACK_MODELS', materialTutorModel, [DEFAULT_TUTOR_MODEL]),
    modelAttemptTimeoutMs: integer('MODEL_ATTEMPT_TIMEOUT_MS', DEFAULT_MODEL_ATTEMPT_TIMEOUT_MS, 250, 20000),
    sessionCapMinutes: integer('SESSION_CAP_MINUTES', 20, 1),
    retentionDays: integer('SESSION_RETENTION_DAYS', 30, 0),
    maxTurns: integer('MAX_TURNS', 60, 1),
    trustProxy: env.TRUST_PROXY === '1',
    turnTimeoutMs: integer('TURN_TIMEOUT_MS', 30000, 2001, 40000),
    materialOrigin,
    materialMaxBytes: integer('MATERIAL_MAX_BYTES', 15 * 1024 * 1024, 1, 15 * 1024 * 1024),
    materialRetentionDays: integer('MATERIAL_RETENTION_DAYS', 7, 1, 30),
    allowMaterialModel: env.MATERIAL_MODEL_ENABLED === '1',
    tesseractPath,
  }
}
