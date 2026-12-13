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

/**
 * 官方 8 个预置音色（性别与风格按硅基流动文档标注）
 * 男生：alex 沉稳 / benjamin 低沉 / charles 磁性 / david 欢快
 * 女生：anna 沉稳 / bella 激情 / claire 温柔 / diana 欢快
 */
export const VOICE_OPTIONS: ReadonlyArray<{
  key: VoiceName
  label: string
  description: string
}> = [
  { key: 'anna', label: 'Anna', description: 'Calm female' },
  { key: 'claire', label: 'Claire', description: 'Gentle female' },
  { key: 'diana', label: 'Diana', description: 'Cheerful female' },
  { key: 'bella', label: 'Bella', description: 'Energetic female' },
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
