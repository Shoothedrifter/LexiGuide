import { resolve } from 'node:path'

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
  sessionCapMinutes: number
  retentionDays: number
  maxTurns: number
  trustProxy: boolean
  turnTimeoutMs: number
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
  if (env.TRUST_PROXY !== undefined && !['0','1'].includes(env.TRUST_PROXY)) throw new Error('TRUST_PROXY 必须是 0 或 1')
  const mode = env.NODE_ENV === 'development' ? 'development' : 'production'
  return {
    mode,
    port: integer('PORT', 3001, 0, 65535),
    host: env.HOST ?? '0.0.0.0',
    upstream,
    apiKey: env.SILICONFLOW_API_KEY?.trim() || undefined,
    staticDir: mode === 'development' ? undefined : resolve(env.STATIC_DIR ?? 'dist'),
    dataDir: resolve(env.DATA_DIR ?? 'data'),
    skillsDir: resolve(env.SKILLS_DIR ?? 'skills'),
    tutorModel: env.TUTOR_MODEL ?? 'zai-org/GLM-5.3-Flash',
    judgeModel: env.JUDGE_MODEL ?? 'zai-org/GLM-5.3-Flash',
    sessionCapMinutes: integer('SESSION_CAP_MINUTES', 20, 1),
    retentionDays: integer('SESSION_RETENTION_DAYS', 30, 0),
    maxTurns: integer('MAX_TURNS', 60, 1),
    trustProxy: env.TRUST_PROXY === '1',
    turnTimeoutMs: integer('TURN_TIMEOUT_MS', 30000, 2001, 40000),
  }
}
