import type { Lang } from '../EvidenceReading/reading-api'

// Cookies are shared across tabs. This separate nonce associates the initiating tab with
// the matching scan. It grants no access without the HttpOnly flow cookie and school code.
const key = 'pilot.wechat.pairing'
type ReturnContext = { pairing: string; lang: Lang; started: number }

export function rememberScan(pairing: string, lang: Lang) {
  sessionStorage.setItem(key, JSON.stringify({ pairing, lang, started: Date.now() }))
}

export function takeScan(): ReturnContext | null {
  try {
    const text = sessionStorage.getItem(key)
    if (!text) return null
    sessionStorage.removeItem(key)
    const item = JSON.parse(text)
    if (typeof item?.pairing === 'string' && (item.lang === 'en' || item.lang === 'zh')
      && Date.now() - item.started < 5 * 60_000) return item
  } catch { /* Device storage is unavailable. No scan can be resumed. */ }
  return null
}
