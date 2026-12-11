/**
 * 硅基流动 ASR 服务（学生语音输入识别）
 *
 * - MediaRecorder 采集 webm/ogg → /api/asr 代理
 * - 英文模式：SenseVoiceSmall（带标点英文转写）
 * - 多语言模式：Qwen3-ASR-1.7B（中英夹杂/粤语最佳，实测）
 * - 失败时由 useSTT 降级到浏览器 SpeechRecognition
 */

import { clientHeaders } from '../../shared/client-headers.ts'

/** 识别语言：'auto' 多语言（粤语/中英夹杂）| 'en' 纯英文 */
export type ASRLanguage = 'auto' | 'en'

/** 录音器：采集学生语音，stop 后回调 Blob */
export class VoiceRecorder {
  private mediaRecorder: MediaRecorder | null = null
  private chunks: Blob[] = []
  private stream: MediaStream | null = null

  static isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof navigator !== 'undefined' &&
      !!navigator.mediaDevices?.getUserMedia &&
      typeof MediaRecorder !== 'undefined'
    )
  }

  async start(): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    this.chunks = []
    this.mediaRecorder = new MediaRecorder(this.stream)
    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data.size > 0) this.chunks.push(e.data)
    }
    this.mediaRecorder.start()
  }

  /** 停止并返回音频 Blob；录音过短返回 null */
  stop(): Promise<Blob | null> {
    return new Promise((resolve) => {
      const rec = this.mediaRecorder
      if (!rec) return resolve(null)
      rec.onstop = () => {
        this.stream?.getTracks().forEach((t) => t.stop())
        this.mediaRecorder = null
        this.stream = null
        const blob = new Blob(this.chunks, { type: rec.mimeType || 'audio/webm' })
        resolve(blob.size > 0 ? blob : null)
      }
      rec.stop()
    })
  }

  abort(): void {
    try {
      this.mediaRecorder?.stop()
    } catch { /* 已停止 */ }
    this.stream?.getTracks().forEach((t) => t.stop())
    this.mediaRecorder = null
    this.stream = null
  }
}

/**
 * 识别语音 → 文本
 * 多语言模式用 Qwen3-ASR-1.7B（实测中英夹杂识别最佳：粤语口音+英文词都转写正确）
 * 英文模式用 SenseVoiceSmall（带标点，英文质量最佳）
 * @throws 网络/服务错误时抛出，由调用方降级
 */
export async function transcribe(blob: Blob, language: 'en' | 'auto'): Promise<string> {
  const model = language === 'en' ? 'FunAudioLLM/SenseVoiceSmall' : 'Qwen/Qwen3-ASR-1.7B'
  const form = new FormData()
  form.append('model', model)
  form.append('file', blob, 'speech.webm')
  if (language === 'en') form.append('language', 'English')
  const res = await fetch('/api/asr', { method: 'POST', headers: clientHeaders(), body: form })
  if (!res.ok) throw new Error(`ASR HTTP ${res.status}`)
  const data = (await res.json()) as { text?: string }
  const text = (data.text ?? '').trim()
  if (!text) throw new Error('ASR empty text')
  return text
}
