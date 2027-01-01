import { useCallback, useEffect, useState } from 'react'
import { clientHeaders } from '../../../shared/client-headers'

type Result<T> = { path: string; data?: T; etag?: string; error?: number }

// Keep only the current authorized response in memory. Both the full release
// and its weekly projection have to disappear on withdrawal or loss of access.
export function useFamilyRelease<T>(path?: string) {
  const [result, setResult] = useState<Result<T>>()
  const [generation, increment] = useState(0)
  const retry = useCallback(() => increment(n => n + 1), [])
  useEffect(() => {
    if (!path) { setResult(undefined); return }
    let active: AbortController | undefined
    let next: number | undefined
    let etag = ''
    async function update(url: string) {
      const controller = new AbortController()
      active = controller
      const timeout = window.setTimeout(() => controller.abort(), 22000)
      try {
        const headers = clientHeaders()
        if (etag) headers['If-None-Match'] = etag
        const response = await fetch(url, { cache: 'no-store', headers, signal: controller.signal })
        if (active !== controller) return
        if (response.status !== 304) {
          if (!response.ok) {
            setResult({ path: url, error: response.status })
            return
          }
          const data = await response.json() as T
          if (active !== controller) return
          etag = response.headers.get('etag') ?? ''
          setResult({ path: url, data, etag })
        }
        next = window.setTimeout(() => void update(url), etag ? 50 : 5000)
      } catch {
        if (active === controller) setResult({ path: url, error: 1 })
      } finally {
        clearTimeout(timeout)
      }
    }
    function cancel() {
      clearTimeout(next)
      active?.abort()
      active = undefined
      etag = ''
    }
    const hide = () => { cancel(); setResult(undefined) }
    const offline = () => { cancel(); setResult({ path, error: 1 }) }
    const verify = () => {
      hide()
      if (!document.hidden) void update(path)
    }
    verify()
    document.addEventListener('visibilitychange', verify)
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', verify)
    window.addEventListener('offline', offline)
    window.addEventListener('online', verify)
    return () => {
      cancel()
      document.removeEventListener('visibilitychange', verify)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', verify)
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', verify)
    }
  }, [path, generation])
  return { etag: result?.path === path ? result?.etag : undefined, data: result?.path === path ? result?.data : undefined,
    error: result?.path === path ? result?.error : undefined, retry }
}
