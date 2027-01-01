/**
 * useSTT — 学生语音输入（双通道）
 *
 * 主通道：MediaRecorder 录音 → /api/asr（SenseVoiceSmall，带标点转写）
 * 降级通道：浏览器 SpeechRecognition（实时转写）
 *
 * 前端麦克风按钮同一位置同一交互（specs §5：🎤 Speak 常驻输入栏）
 * 录音期间仅状态标记（⏹️），无动画。
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { transcribe, VoiceRecorder } from '../lib/asr'

export function useSTT(onFinal: (text: string) => void, requested = true, language: 'auto' | 'en' = 'auto') {
  // Browser SpeechRecognition may send speech off-device even without an API key.
  const enabled = requested && import.meta.env.VITE_WADE_DEMO !== '1'
  const [listening, setListening] = useState(false)
  const [processing, setProcessing] = useState(false)
  const finalCb = useRef(onFinal)
  useEffect(() => {
    finalCb.current = onFinal
  }, [onFinal])
  const langRef = useRef(language)
  useEffect(() => {
    langRef.current = language
  }, [language])

  const recorderRef = useRef<VoiceRecorder | null>(null)
  const generation = useRef(0)
  const recognition = useRef<SpeechRecognitionLike | null>(null)
  const starting = useRef(false)

  /* ---------- 浏览器 SpeechRecognition（降级通道） ---------- */

  type SpeechRecognitionCtor = new () => SpeechRecognitionLike

  interface SpeechRecognitionLike {
    lang: string
    continuous: boolean
    interimResults: boolean
    onresult: ((e: SpeechRecognitionEventLike) => void) | null
    onend: (() => void) | null
    onerror: ((e: { error?: string }) => void) | null
    start(): void
    stop(): void
    abort(): void
  }

  interface SpeechRecognitionEventLike {
    resultIndex: number
    results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>
  }

  function getRecognitionCtor(): SpeechRecognitionCtor | null {
    if (typeof window === 'undefined') return null
    const w = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor
      webkitSpeechRecognition?: SpeechRecognitionCtor
    }
    return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
  }

  const browserSTTSupported = getRecognitionCtor() !== null
  const recorderSupported = VoiceRecorder.isSupported()

  /** 降级：浏览器实时识别 */
  const startBrowserSTT = useCallback(() => {
    const Ctor = getRecognitionCtor()
    if (!Ctor) return
    const rec = new Ctor()
    recognition.current = rec
    rec.lang = 'en-US'
    rec.continuous = false
    rec.interimResults = false
    rec.onresult = (e) => {
      const res = e.results[e.results.length - 1]
      const alt = res?.[0]
      if (recognition.current === rec && alt?.transcript) finalCb.current(alt.transcript.trim())
    }
    rec.onend = rec.onerror = () => {
      if (recognition.current === rec) {
        recognition.current = null
        setListening(false)
      }
    }
    setListening(true)
    try {
      rec.start()
    } catch {
      recognition.current = null
      setListening(false)
    }
  }, [])

  /* ---------- 录音 + ASR（主通道） ---------- */

  const toggle = useCallback(() => {
    if (listening || starting.current || processing) return
    if (!enabled) return

    if (recorderSupported) {
      const rec = new VoiceRecorder()
      const attempt = generation.current
      starting.current = true
      rec.start()
        .then(() => {
          if (attempt !== generation.current) { rec.abort(); return }
          recorderRef.current = rec
          setListening(true)
        })
        .catch(() => {
          // 麦克风权限失败等 → 降级浏览器识别
          rec.abort()
          if (attempt === generation.current) startBrowserSTT()
        })
        .finally(() => { if (attempt === generation.current) starting.current = false })
    } else if (browserSTTSupported) {
      startBrowserSTT()
    }
  }, [listening, processing, enabled, recorderSupported, browserSTTSupported, startBrowserSTT])

  /** 停止录音 → ASR 识别 → 回调文本；识别失败降级浏览器识别重说一次 */
  const stopRecording = useCallback(async () => {
    const rec = recorderRef.current
    if (!rec) { recognition.current?.stop(); return }
    const attempt = generation.current
    recorderRef.current = null
    setListening(false)
    setProcessing(true)
    try {
      const blob = await rec.stop()
      if (blob && attempt === generation.current) {
        const text = await transcribe(blob, langRef.current)
        if (attempt === generation.current) finalCb.current(text)
      }
    } catch {
      // ASR 失败：提示用户用浏览器识别通道重说
      if (attempt === generation.current) startBrowserSTT()
    } finally {
      if (attempt === generation.current) setProcessing(false)
    }
  }, [startBrowserSTT])

  const stop = useCallback(() => {
    generation.current++
    starting.current = false
    const rec = recognition.current
    recognition.current = null
    rec?.abort()
    recorderRef.current?.abort()
    recorderRef.current = null
    setListening(false)
    setProcessing(false)
  }, [])

  useLayoutEffect(() => enabled ? stop : undefined, [enabled, stop])

  return {
    supported: enabled && (recorderSupported || browserSTTSupported),
    listening,
    processing,
    toggle,
    /** 录音中点击 = 停止并识别 */
    onFinish: stopRecording,
    stop,
  }
}
