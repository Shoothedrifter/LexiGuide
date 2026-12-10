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

/* ---------- 系统语音智能优选（Mac 上避开机械嗓音） ---------- */

const SYSTEM_VOICE_BLACKLIST = [
  'fred', 'albert', 'bad', 'bahh', 'bells', 'boing', 'bruce',
  'deranged', 'hysterical', 'junior', 'ralph', 'trinoids', 'whisper', 'zarvox',
]

/** 评分挑选系统 en 嗓音：优先女声 + 自然命名（Samantha/Ava/Google） */
function pickSystemVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const en = voices.filter(
    (v) => v.lang.toLowerCase().startsWith('en') &&
      !SYSTEM_VOICE_BLACKLIST.includes(v.name.toLowerCase())
  )
  if (en.length === 0) return null
  const score = (v: SpeechSynthesisVoice): number => {
    let s = 0
    const n = v.name.toLowerCase()
    if (n.includes('samantha') || n.includes('ava') || n.includes('allison')) s += 10
    if (n.includes('google')) s += 8
    if (n.includes('natural') || n.includes('premium') || n.includes('enhanced')) s += 6
    if (n.includes('female')) s += 3
    if (v.lang === 'en-US') s += 2
    if (v.localService) s += 1
    return s
  }
  return [...en].sort((a, b) => score(b) - score(a))[0] ?? null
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

  /* 系统语音：嗓音清单 + 优选 */
  const [systemVoice, setSystemVoice] = useState<SpeechSynthesisVoice | null>(null)
  const systemSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window

  useEffect(() => {
    if (!systemSupported) return
    const load = () => {
      const picked = pickSystemVoice(window.speechSynthesis.getVoices())
      setSystemVoice(picked)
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

  /** 系统语音通道 */
  const speakSystem = useCallback(
    (text: string) => {
      if (!systemSupported) return
      const synth = window.speechSynthesis
      synth.cancel()
      const u = new SpeechSynthesisUtterance(text)
      u.rate = Math.min(1.2, Math.max(0.8, rateRef.current))
      u.lang = 'en-US'
      if (systemVoice) u.voice = systemVoice
      u.onstart = () => setSpeaking(true)
      u.onend = () => setSpeaking(false)
      u.onerror = () => setSpeaking(false)
      synth.speak(u)
    },
    [systemSupported, systemVoice]
  )

  /** 统一播报入口：按引擎选择，CosyVoice 失败自动降级 */
  const speak = useCallback(
    (text: string) => {
      if (!enabledRef.current) return
      stop()
      if (engineRef.current === 'cosyvoice') {
        void speakCosyVoice(text).then((ok) => {
          if (!ok) speakSystem(text)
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
