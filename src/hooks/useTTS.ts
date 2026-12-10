/**
 * useTTS — 双通道语音播报
 *
 * 主通道：硅基流动 CosyVoice2（自然人声，经 /api/tts 代理）
 * 降级通道：Web Speech API SpeechSynthesis（离线即时）
 *
 * 依据：specs §3 F2/F3 + 用户确认 alex 音色
 * - AI 消息自动播报（延迟 0.5s 防惊吓）
 * - Replay 逐条可重播
 * - 语速 0.8–1.2x；CosyVoice 失败自动降级并静默
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { synthesize, type VoiceName } from '../lib/tts'

export interface TTSOptions {
  rate: number
  enabled: boolean
  /** 'cosyvoice' 高品质 | 'system' 系统（离线兜底用户偏好） */
  engine: 'cosyvoice' | 'system'
  voice: VoiceName
}

/* ---------- 浏览器降级通道：仅允许 Google 远程嗓音（谷歌翻译同款） ---------- */
/* 用户明确要求：绝不允许降级到系统机器嗓音（Fred 等恐怖声音） */

/** 找 Chrome 的 Google en-US 嗓音（谷歌翻译发音同款）；找不到返回 null（宁可不播） */
function pickGoogleVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const googleEn = voices.filter(
    (v) => v.name.toLowerCase().includes('google') && v.lang === 'en-US'
  )
  if (googleEn.length > 0) return googleEn[0]
  return null
}

export function useTTS({ rate, enabled, engine, voice }: TTSOptions) {
  const [speaking, setSpeaking] = useState(false)
  const rateRef = useRef(rate)
  const engineRef = useRef(engine)
  const voiceRef = useRef(voice)
  const enabledRef = useRef(enabled)

  useEffect(() => {
    rateRef.current = rate
    engineRef.current = engine
    voiceRef.current = voice
    enabledRef.current = enabled
  }, [rate, engine, voice, enabled])

  /* 浏览器降级：Google 嗓音清单 */
  const [googleVoice, setGoogleVoice] = useState<SpeechSynthesisVoice | null>(null)
  const systemSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window

  useEffect(() => {
    if (!systemSupported) return
    const load = () => {
      setGoogleVoice(pickGoogleVoice(window.speechSynthesis.getVoices()))
    }
    load()
    window.speechSynthesis.addEventListener('voiceschanged', load)
    return () => window.speechSynthesis.removeEventListener('voiceschanged', load)
  }, [systemSupported])

  /* CosyVoice：<audio> 元素播放 */
  const audioRef = useRef<HTMLAudioElement | null>(null)

  const stop = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.src = ''
      audioRef.current = null
    }
    if (systemSupported) window.speechSynthesis.cancel()
    setSpeaking(false)
  }, [systemSupported])

  /** CosyVoice 通道（失败返回 false，供降级） */
  const speakCosyVoice = useCallback(async (text: string): Promise<boolean> => {
    try {
      const blob = await synthesize(text, voiceRef.current, rateRef.current)
      const url = URL.createObjectURL(blob)
      const audio = new Audio(url)
      audioRef.current = audio
      audio.onended = () => {
        setSpeaking(false)
        URL.revokeObjectURL(url)
        if (audioRef.current === audio) audioRef.current = null
      }
      audio.onerror = () => {
        setSpeaking(false)
        URL.revokeObjectURL(url)
        if (audioRef.current === audio) audioRef.current = null
      }
      setSpeaking(true)
      await audio.play()
      return true
    } catch {
      return false
    }
  }, [])

  /** 系统语音通道：仅 Google 嗓音（无则静默——绝不出现机器嗓音） */
  const speakSystem = useCallback(
    (text: string) => {
      if (!systemSupported || !googleVoice) return
      const synth = window.speechSynthesis
      synth.cancel()
      const u = new SpeechSynthesisUtterance(text)
      u.rate = Math.min(1.2, Math.max(0.8, rateRef.current))
      u.lang = 'en-US'
      u.voice = googleVoice
      u.onstart = () => setSpeaking(true)
      u.onend = () => setSpeaking(false)
      u.onerror = () => setSpeaking(false)
      synth.speak(u)
    },
    [systemSupported, googleVoice]
  )

  /** 统一播报入口：CosyVoice（失败重试一次）→ Google 嗓音降级 */
  const speak = useCallback(
    (text: string) => {
      if (!enabledRef.current) return
      stop()
      if (engineRef.current === 'cosyvoice') {
        // 两次尝试（间隔 800ms），都失败才降级 Google 嗓音
        void speakCosyVoice(text).then((ok) => {
          if (!ok) {
            window.setTimeout(() => {
              void speakCosyVoice(text).then((ok2) => {
                if (!ok2) speakSystem(text)
              })
            }, 800)
          }
        })
      } else {
        speakSystem(text)
      }
    },
    [stop, speakCosyVoice, speakSystem]
  )

  /** 自动播报：AI 新消息出现后 0.5s 触发（防惊吓延迟） */
  const speakAuto = useCallback(
    (text: string) => {
      if (!enabledRef.current) return
      window.setTimeout(() => speak(text), 500)
    },
    [speak]
  )

  // 卸载时停止
  useEffect(() => stop, [stop])

  return { supported: true, speaking, speak, speakAuto, stop }
}
