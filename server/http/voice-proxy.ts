import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { readFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { ApiError } from '../../shared/contracts.ts'
import { readBody } from './body.ts'
import { sendError } from './errors.ts'

const COSYVOICE_MODEL = 'FunAudioLLM/CosyVoice2-0.5B'
const CLAIRE_PRESET = `${COSYVOICE_MODEL}:claire`
const CHARACTER_REFERENCES = new Map([
  [CLAIRE_PRESET, {
    file: new URL('./voice-references/amber.mp3', import.meta.url),
    text: 'The lighthouse keeper watched the storm roll in across the harbor, and thought about everything he had left behind.',
    pace: 0.96,
  }],
  [`${COSYVOICE_MODEL}:bella`, {
    file: new URL('./voice-references/kathleen.mp3', import.meta.url),
    text: 'I followed the line of the proposed railroad, looking for chances. A combination of Canadian capital quickly organized and petitioned for the same privileges.',
    pace: 0.92,
  }],
])

interface SpeechPayload {
  input: string
  model?: unknown
  voice?: unknown
  speed?: unknown
  references?: unknown
}

interface VoiceOptions { upstream?: string; apiKey?: string; timeoutMs?: number; log: (value: unknown) => void }
export async function proxyVoice(req: IncomingMessage, res: ServerResponse, url: URL, options: VoiceOptions) {
  if (!options.apiKey) throw new ApiError(502, 'UPSTREAM_ERROR', '语音服务未配置')
  const asr = url.pathname === '/api/asr'
  let body = await readBody(req, asr ? 5 * 1024 * 1024 : 64 * 1024)
  if (!asr) {
    let value: SpeechPayload
    try {
      value = JSON.parse(body.toString())
      if (typeof value.input !== 'string' || !value.input.trim() || value.input.length > 500) throw Error()
    } catch { throw new ApiError(400, 'BAD_REQUEST', '语音文本须为 1–500 字符') }
    const reference = value.model === COSYVOICE_MODEL && typeof value.voice === 'string'
      ? CHARACTER_REFERENCES.get(value.voice)
      : undefined
    if (reference) {
      const audio = await readFile(reference.file, 'base64')
      value.voice = ''
      value.references = [{ audio: `data:audio/mpeg;base64,${audio}`, text: reference.text }]
      const speed = value.speed === undefined ? 1 : value.speed
      if (typeof speed === 'number' && speed >= 0.25 && speed <= 4) {
        value.speed = Math.max(0.25, speed * reference.pace)
      }
      body = Buffer.from(JSON.stringify(value))
    } else if (value.model === COSYVOICE_MODEL && value.voice === `${COSYVOICE_MODEL}:diana`) {
      // Resolve the character mapping once, then forward the original Claire preset.
      value.voice = CLAIRE_PRESET
      delete value.references
      body = Buffer.from(JSON.stringify(value))
    }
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
