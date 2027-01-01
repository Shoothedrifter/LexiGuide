import { createContext, useContext, useLayoutEffect, useState } from 'react'
import type { Lang } from '../components/EvidenceReading/reading-api'

// Keep the existing preference. Open teacher and student windows can switch independently.
const key = 'lexiguide.reading.language'
export const LocaleContext = createContext<{ lang: Lang; setLang: (lang: Lang) => void } | null>(null)

export function useStoredLocale() {
  const [lang, setLang] = useState<Lang>(() => localStorage.getItem(key) === 'zh' ? 'zh' : 'en')
  useLayoutEffect(() => { document.documentElement.lang = lang === 'zh' ? 'zh-Hant' : 'en' }, [lang])
  return { lang, setLang(next: Lang) { localStorage.setItem(key, next); setLang(next) } }
}

export function useLocale() {
  const locale = useContext(LocaleContext)
  if (!locale) throw Error('Missing LocaleContext')
  const { lang, setLang } = locale
  const t = (en: string, zh: string) => lang === 'zh' ? zh : en
  return { lang, setLang, t }
}
