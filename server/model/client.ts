import { setTimeout as delay } from 'node:timers/promises'
import { ModelBudget } from './budget.ts'

export interface ToolCall { id: string; type: 'function'; function: { name: string; arguments: string } }
export interface ModelMessage { role: 'system'|'user'|'assistant'|'tool'; content: string | null; tool_calls?: ToolCall[]; tool_call_id?: string }
export interface ModelReply { text: string; toolCalls: ToolCall[]; usage: Record<string, number>; elapsedMs: number; finishReason?: 'length' }
export interface ChatInput {
  model: string; messages: ModelMessage[]; budget: ModelBudget; signal?: AbortSignal
  tools?: unknown[]; temperature?: number; maxTokens?: number; enableThinking?: boolean
  perCallTimeoutMs?: number; disableRetry?: boolean
}
export interface ModelClient { chat(input: ChatInput): Promise<ModelReply> }
interface ClientOptions { apiKey?: string; upstream?: string; fetch?: typeof globalThis.fetch; sleep?: (ms: number, signal?: AbortSignal) => Promise<void>; perCallTimeoutMs?: number }

export class ModelError extends Error {
  readonly code: 'UPSTREAM'|'NETWORK'|'INVALID_RESPONSE'|'TIMEOUT'
  readonly status?: number
  readonly retryAfterMs?: number
  readonly elapsedMs?: number
  constructor(message: string, code: ModelError['code'], status?: number, retryAfterMs?: number, elapsedMs?: number) {
    super(message); this.name = 'ModelError'; this.code = code; this.status = status; this.retryAfterMs = retryAfterMs; this.elapsedMs = elapsedMs
  }
}
export function abortError(): Error { return new DOMException('请求已取消', 'AbortError') }

export function createModelClient(options: ClientOptions): ModelClient {
  const callFetch = options.fetch ?? globalThis.fetch
  const sleep = options.sleep ?? ((ms, signal) => delay(ms, undefined, { signal }))
  const url = new URL('/v1/chat/completions', options.upstream ?? 'https://api.siliconflow.cn').href
  return {
    async chat(input) {
      const chatStarted = performance.now()
      const timedError = (error: ModelError) => new ModelError(error.message, error.code, error.status, error.retryAfterMs, Math.max(0, performance.now() - chatStarted))
      if (!options.apiKey) throw timedError(new ModelError('模型密钥未配置', 'UPSTREAM'))
      while (true) {
        if (input.signal?.aborted) throw abortError()
        input.budget.acquireAttempt()
        const started = performance.now()
        let responseStatus: number | undefined
        const controller = new AbortController()
        const cancel = () => controller.abort(abortError())
        input.signal?.addEventListener('abort', cancel, { once: true })
        const timeoutMs = Math.min(options.perCallTimeoutMs ?? 20000, input.perCallTimeoutMs ?? Infinity, input.budget.remaining())
        const timer = setTimeout(() => controller.abort(new ModelError('模型调用超时', 'TIMEOUT', responseStatus)), timeoutMs)
        let rejectOnAbort: (() => void) | undefined
        const aborted = new Promise<never>((_, reject) => {
          rejectOnAbort = () => reject(input.signal?.aborted ? abortError() : controller.signal.reason)
          controller.signal.addEventListener('abort', rejectOnAbort, { once: true })
        })
        try {
          const operation = async (): Promise<ModelReply> => {
            const response = await callFetch(url, {
              method: 'POST', signal: controller.signal,
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${options.apiKey}` },
              body: JSON.stringify({ model: input.model, temperature: input.temperature ?? 0.6, max_tokens: input.maxTokens ?? 300,
                thinking: { type: 'disabled' }, ...(input.enableThinking === undefined ? {} : { enable_thinking: input.enableThinking }),
                messages: input.messages, ...(input.tools?.length ? { tools: input.tools } : {}) }),
            })
            responseStatus = response.status
            if (!response.ok) {
              const retryHeader = response.headers.get('retry-after')
              const retryAfterMs = retryHeader && /^\d+(?:\.\d+)?$/.test(retryHeader) ? Number(retryHeader) * 1000 : 100
              await response.body?.cancel().catch(() => {})
              throw new ModelError(`模型上游返回 ${response.status}`, 'UPSTREAM', response.status, retryAfterMs)
            }
            let data: any
            try { data = await response.json() } catch { throw new ModelError('模型响应不是有效 JSON', 'INVALID_RESPONSE', response.status) }
            if (controller.signal.aborted || performance.now() - started >= timeoutMs || input.budget.remaining() <= 0) {
              throw new ModelError('模型调用超时', 'TIMEOUT', response.status)
            }
            const choice = data?.choices?.[0]
            const message = choice?.message
            if (!message || (message.content != null && typeof message.content !== 'string')) throw new ModelError('模型缺少有效消息', 'INVALID_RESPONSE', response.status)
            const toolCalls = message.tool_calls ?? []
            if (!Array.isArray(toolCalls) || toolCalls.some((call: any) => !call || typeof call.id !== 'string' || call.type !== 'function' || typeof call.function?.name !== 'string' || typeof call.function?.arguments !== 'string')) throw new ModelError('模型工具调用格式无效', 'INVALID_RESPONSE', response.status)
            const text = (message.content ?? '').trim()
            if (!text && toolCalls.length === 0) throw new ModelError('模型返回空消息', 'INVALID_RESPONSE', response.status)
            const usage: Record<string, number> = {}
            if (data.usage && typeof data.usage === 'object') for (const [key, value] of Object.entries(data.usage)) if (typeof value === 'number' && Number.isFinite(value)) usage[key] = value
            return {
              text, toolCalls, usage, elapsedMs: performance.now() - started,
              ...(choice.finish_reason === 'length' ? { finishReason: 'length' } : {}),
            }
          }
          return await Promise.race([operation(), aborted])
        } catch (cause) {
          if (input.signal?.aborted) throw abortError()
          const error = cause instanceof ModelError ? cause : new ModelError('模型网络请求失败', 'NETWORK')
          const retryable = error.code === 'NETWORK' || error.code === 'UPSTREAM' && (error.status === 429 || (error.status ?? 0) >= 500)
          if (input.disableRetry || !retryable || !input.budget.acquireRetry()) throw timedError(error)
          const wait = error.retryAfterMs ?? 100
          if (wait >= input.budget.remaining()) throw timedError(new ModelError('模型重试预算已耗尽', 'TIMEOUT', error.status))
          // 先清本次调用资源，再等共享退避；外部取消同样终止退避。
          clearTimeout(timer)
          await sleep(wait, input.signal)
        } finally {
          clearTimeout(timer)
          input.signal?.removeEventListener('abort', cancel)
          if (rejectOnAbort) controller.signal.removeEventListener('abort', rejectOnAbort)
        }
      }
    },
  }
}
