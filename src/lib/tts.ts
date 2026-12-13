/**
 * 硅基流动 CosyVoice2 高品质 TTS 服务
 *
 * - 浏览器同源 POST /api/tts → Vite 代理转发（密钥不进前端包）
 * - 返回 mp3 Blob → <audio> 播放，替代系统 SpeechSynthesis
 * - 失败时由 useTTS 自动降级到 Web Speech API
 * - 语速：CosyVoice2 speed 参数区间 0.25–4.0，App 设置 0.8–1.2
 */

import { clientHeaders } from '../../shared/client-headers.ts'

export type VoiceName =
  | 'alex' | 'benjamin' | 'charles' | 'david'
  | 'anna' | 'bella' | 'claire' | 'diana'

/** 角色音色选项使用稳定的角色键，实际音色由服务端映射。 */
export const VOICE_OPTIONS: ReadonlyArray<{
  key: VoiceName
  label: string
  description: string
}> = [
  { key: 'anna', label: 'Anna', description: 'Calm female' },
  { key: 'claire', label: 'Claire', description: 'Warm and upbeat' },
  { key: 'diana', label: 'Diana', description: 'Gentle female' },
  { key: 'bella', label: 'Bella', description: 'Grounded and confident' },
  { key: 'alex', label: 'Alex', description: 'Calm male' },
  { key: 'benjamin', label: 'Benjamin', description: 'Deep male' },
  { key: 'charles', label: 'Charles', description: 'Rich male' },
  { key: 'david', label: 'David', description: 'Cheerful male' },
] as const

export function isVoiceName(voice: unknown): voice is VoiceName {
  return VOICE_OPTIONS.some(({ key }) => key === voice)
}

const MODEL = 'FunAudioLLM/CosyVoice2-0.5B'

/** 语速映射：App 档位（0.8–1.2）→ CosyVoice speed 参数 */
function mapRate(appRate: number): number {
  const r = Math.min(1.2, Math.max(0.8, appRate))
  return r // CosyVoice speed 区间足够覆盖，直接透传
}

/**
 * 合成语音（mp3 Blob）
 * @throws 网络或服务错误时抛出，由调用方降级
 */
export async function synthesize(text: string, voice: VoiceName, rate: number, signal?: AbortSignal): Promise<Blob> {
  const res = await fetch('/api/tts', {
    method: 'POST',
    headers: clientHeaders(true),
    signal,
    body: JSON.stringify({
      model: MODEL,
      input: text,
      voice: `${MODEL}:${voice}`,
      response_format: 'mp3',
      speed: mapRate(rate),
    }),
  })
  if (!res.ok) throw new Error(`TTS HTTP ${res.status}`)
  const blob = await res.blob()
  if (blob.size === 0) throw new Error('TTS empty blob')
  return blob
}
