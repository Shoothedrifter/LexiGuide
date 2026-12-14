import { abortError, ModelError } from './client.ts'
import type { ChatInput, ModelClient, ModelReply } from './client.ts'

export interface ModelPoolAttempt {
  model: string
  elapsedMs: number
  usage: Record<string, number>
  errorCode?: ModelError['code'] | 'ABORTED' | 'UNKNOWN'
  status?: number
}

interface PoolChatInput extends ChatInput {
  fallbackModels?: readonly string[]
  attemptTimeoutMs?: number
  reserveMs?: number
  reserveAttempts?: number
  accept?: (reply: ModelReply) => boolean
  onAttempt?: (attempt: ModelPoolAttempt) => void
}

function canFailOver(error: unknown): boolean {
  if (!(error instanceof ModelError)) return false
  if (error.code !== 'UPSTREAM') return true
  const status = error.status ?? 0
  return status === 408 || status === 429 || (status >= 500 && status <= 599 && status !== 501 && status !== 505)
}

/** The candidates share the caller's turn budget. Only the selected response leaves the pool. */
export function createModelPool(client: ModelClient) {
  return {
    async chat({
      fallbackModels = [], attemptTimeoutMs, reserveMs = 0, reserveAttempts = 0, accept, onAttempt, ...request
    }: PoolChatInput): Promise<ModelReply> {
      const models = [...new Set([request.model, ...fallbackModels])]
      const limitPerModel = models.length > 1 || attemptTimeoutMs !== undefined || reserveMs > 0 || reserveAttempts > 0
      let lastError: unknown
      for (const [index, model] of models.entries()) {
        if (request.signal?.aborted) throw abortError()
        const remainingMs = request.budget.remaining() - reserveMs
        const candidatesLeft = Math.min(models.length - index, request.budget.remainingAttempts() - reserveAttempts)
        // Keep part of this stage's time for each remaining candidate, as well as any later-stage reserve.
        const timeoutMs = Math.floor(Math.min(attemptTimeoutMs ?? Infinity, remainingMs / candidatesLeft))
        if (candidatesLeft <= 0 || timeoutMs < 1) throw lastError ?? new Error('模型整轮预算已耗尽')
        const started = performance.now()
        let reply: ModelReply | undefined
        try {
          reply = await client.chat({
            ...request, model,
            ...(limitPerModel ? {
              perCallTimeoutMs: Math.min(request.perCallTimeoutMs ?? Infinity, timeoutMs), disableRetry: true,
            } : {}),
          })
          if (request.signal?.aborted) throw abortError()
          if (reply.finishReason === 'length' || (accept && !accept(reply))) {
            throw new ModelError('模型响应未完成或格式无效', 'INVALID_RESPONSE', undefined, undefined, reply.elapsedMs)
          }
        } catch (error) {
          const modelError = error instanceof ModelError ? error : undefined
          const aborted = request.signal?.aborted || error instanceof Error && error.name === 'AbortError'
          const status = modelError?.status
          const elapsedMs = modelError?.elapsedMs
          onAttempt?.({
            model,
            elapsedMs: elapsedMs !== undefined && Number.isFinite(elapsedMs) && elapsedMs >= 0 ? elapsedMs : Math.max(0, performance.now() - started),
            usage: reply?.usage ?? {},
            errorCode: aborted ? 'ABORTED' : modelError?.code ?? 'UNKNOWN',
            ...(Number.isInteger(status) && status! >= 100 && status! <= 599 ? { status } : {}),
          })
          if (aborted) throw abortError()
          if (!canFailOver(error)) throw error
          lastError = error
          continue
        }
        onAttempt?.({ model, elapsedMs: reply.elapsedMs, usage: reply.usage })
        return reply
      }
      throw lastError
    },
  }
}
