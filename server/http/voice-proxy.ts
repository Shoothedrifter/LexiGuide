import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { ApiError } from '../../shared/contracts.ts'
import { readBody } from './body.ts'
import { sendError } from './errors.ts'
interface VoiceOptions { upstream?: string; apiKey?: string; timeoutMs?: number; log: (value: unknown) => void }
export async function proxyVoice(req: IncomingMessage, res: ServerResponse, url: URL, options: VoiceOptions) {
  if (!options.apiKey) throw new ApiError(502, 'UPSTREAM_ERROR', '语音服务未配置')
  const asr = url.pathname === '/api/asr'
  const body = await readBody(req, asr ? 5 * 1024 * 1024 : 64 * 1024)
  if (!asr) {
    try {
      const value = JSON.parse(body.toString())
      if (typeof value.input !== 'string' || !value.input.trim() || value.input.length > 500) throw Error()
    } catch { throw new ApiError(400, 'BAD_REQUEST', '语音文本须为 1–500 字符') }
  }
  const target = new URL(asr ? '/v1/audio/transcriptions' : '/v1/audio/speech', options.upstream ?? 'https://api.siliconflow.cn')
  let withdrawn = false
  const upstream = (target.protocol === 'https:' ? httpsRequest : httpRequest)(target, {
    method: 'POST', path: target.pathname + url.search,
    // 只准许业务所需头，避免把客户端身份、cookie 和代理头送第三方。
    headers: { authorization: `Bearer ${options.apiKey}`, 'content-type': req.headers['content-type'] ?? 'application/octet-stream', 'content-length': body.length },
  }, response => {
    const status = response.statusCode ?? 502
    if (status < 200 || status >= 300) options.log({ event: 'voice_upstream_status', status, path: url.pathname })
    const headers = { ...response.headers }
    for (const name of Object.keys(headers)) if (/^(connection|transfer-encoding|set-cookie|access-control-)/i.test(name)) delete headers[name]
    res.writeHead(status, headers)
    response.pipe(res)
    response.on('error', () => { if (!withdrawn) options.log({ event: 'voice_response_interrupted', path: url.pathname }); res.destroy() })
    response.on('close', () => { if (!response.complete) res.destroy() })
  })
  // 使用总计时器而非 socket idle timeout，上游滴流也不能无限延长。
  const timer = setTimeout(() => upstream.destroy(new ApiError(504, 'UPSTREAM_TIMEOUT', '语音服务超时')), options.timeoutMs ?? 30000)
  const clear = () => clearTimeout(timer)
  upstream.on('error', error => {
    clear()
    if (!withdrawn) { options.log({ event: 'voice_request_failed', path: url.pathname }); sendError(res, error instanceof ApiError ? error : new ApiError(502, 'UPSTREAM_ERROR', '语音上游不可用'), options.log) }
  })
  res.once('close', () => { clear(); if (!res.writableFinished) { withdrawn = true; upstream.destroy() } })
  res.once('finish', clear)
  upstream.end(body)
}
