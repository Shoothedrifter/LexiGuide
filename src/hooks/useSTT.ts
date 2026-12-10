/**
 * useSTT — Web Speech API SpeechRecognition 封装
 * 依据：functions_uxui_specs.md §3 F2（可选语音输入）
 * Chrome: window.SpeechRecognition；Safari: webkitSpeechRecognition
 */

import { useCallback, useEffect, useRef, useState } from 'react'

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

export function useSTT(onFinal: (text: string) => void) {
  const [listening, setListening] = useState(false)
  const recRef = useRef<SpeechRecognitionLike | null>(null)
  const finalCb = useRef(onFinal)
  useEffect(() => {
    finalCb.current = onFinal
  }, [onFinal])

  const supported = getRecognitionCtor() !== null

  const toggle = useCallback(() => {
    const Ctor = getRecognitionCtor()
    if (!Ctor) return
    if (recRef.current) {
      recRef.current.stop()
      return
    }
    const rec = new Ctor()
    rec.lang = 'en-US'
    rec.continuous = false
    rec.interimResults = false
    rec.onresult = (e) => {
      const res = e.results[e.results.length - 1]
      const alt = res?.[0]
      if (alt?.transcript) finalCb.current(alt.transcript.trim())
    }
    rec.onend = () => {
      setListening(false)
      recRef.current = null
    }
    rec.onerror = () => {
      setListening(false)
      recRef.current = null
    }
    recRef.current = rec
    setListening(true)
    try {
      rec.start()
    } catch {
      setListening(false)
      recRef.current = null
    }
  }, [])

  const stop = useCallback(() => {
    recRef.current?.abort()
    recRef.current = null
    setListening(false)
  }, [])

  useEffect(() => stop, [stop])

  return { supported, listening, toggle, stop }
}
