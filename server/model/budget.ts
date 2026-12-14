/** 整轮唯一预算对象：续轮、判定、修复、传输重试不能重置计时与次数。 */
export class ModelBudget {
  attempts = 0
  retries = 0
  readonly deadline: number
  private readonly now: () => number
  private readonly maxAttempts: number

  constructor(options: { timeoutMs?: number; now?: () => number; maxAttempts?: number } = {}) {
    this.now = options.now ?? (() => performance.now())
    this.deadline = this.now() + (options.timeoutMs ?? 28000)
    this.maxAttempts = options.maxAttempts ?? 6
  }
  remaining(): number { return Math.max(0, this.deadline - this.now()) }
  remainingAttempts(): number { return Math.max(0, this.maxAttempts - this.attempts) }
  canAttempt(): boolean { return this.remaining() > 0 && this.remainingAttempts() > 0 }
  acquireAttempt(): void {
    if (!this.canAttempt()) throw new Error('模型整轮预算已耗尽')
    this.attempts++
  }
  acquireRetry(): boolean {
    if (this.retries >= 1 || this.remaining() <= 0 || this.attempts >= this.maxAttempts) return false
    this.retries++
    return true
  }
}
