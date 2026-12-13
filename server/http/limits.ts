import { ApiError } from '../../shared/contracts.ts'
export interface LimitConfig {
  global: number; ip: number; create: number; session: number
  materialAccess: number; materialUpload: number; materialRead: number
}
export class RateLimits {
  private buckets = new Map<string, { count: number; expires: number }>()
  private limits: LimitConfig
  private now: () => number
  constructor(limits: Partial<LimitConfig> = {}, now = Date.now) {
    this.limits = { global: 300, ip: 60, create: 20, session: 30, materialAccess: 20, materialUpload: 12, materialRead: 60, ...limits }
    this.now = now
  }
  take(kind: keyof LimitConfig, key: string) {
    const now = this.now()
    for (const [id, bucket] of this.buckets) if (bucket.expires <= now) this.buckets.delete(id)
    const id = `${kind}:${key}`
    const bucket = this.buckets.get(id) ?? { count: 0, expires: now + 60000 }
    if (++bucket.count > this.limits[kind]) throw new ApiError(429, 'RATE_LIMITED', '请求过于频繁，请稍后重试')
    this.buckets.set(id, bucket)
  }
}
