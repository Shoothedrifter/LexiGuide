import { useEffect } from 'react'
import { clientHeaders } from '../../shared/client-headers'

export function progressChanged(plan = false) {
  window.dispatchEvent(new Event('pilot-progress'))
  if (plan) window.dispatchEvent(new Event('pilot-plan'))
}

export async function personalRequest<T>(owner: string, path: string, data?: object, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/me/' + path, {
    method: data ? 'POST' : 'GET', cache: 'no-store', signal,
    headers: { ...clientHeaders(!!data), 'X-LexiGuide-Owner': owner },
    body: data && JSON.stringify(data), keepalive: path === 'activity-time',
  })
  if (!response.ok) throw new Error(String(response.status))
  return response.json()
}

// No open-page timer. Each trusted interaction buys at most a minute of foreground time.
// Only timestamps and identifiers travel to the server. Duplicated tabs are merged there.
export function useActivityTime(owner: string | undefined, activityId: string | null | undefined, scope: string) {
  useEffect(() => {
    if (!owner || !activityId) return
    let start = 0, last = 0
    const flush = (stop: boolean) => {
      if (!start) return
      const now = Date.now()
      const endMs = Math.min(now, last + 60_000)
      if (endMs > start) {
        void personalRequest(owner, 'activity-time', {
          requestId: crypto.randomUUID(), activityId, startMs: start, endMs, mode: 'interaction',
        }).then(() => progressChanged()).catch(() => {}) // Missing time stays unknown.
      }
      start = stop || now >= last + 60_000 ? 0 : endMs
    }
    const stop = () => flush(true)
    const onAction = (event: Event) => {
      if (!event.isTrusted || document.hidden || !document.hasFocus()) return
      if (!(event.target instanceof Element) || !event.target.closest(scope)) return stop()
      const now = Date.now()
      if (now - last > 60_000) stop()
      last = now
      start ||= now
    }
    const watch = ['keydown', 'pointerdown', 'input', 'wheel', 'touchmove']
    watch.forEach(key => document.addEventListener(key, onAction, { capture: true, passive: true }))
    const tick = window.setInterval(() => flush(document.hidden || !document.hasFocus()), 15000)
    document.addEventListener('visibilitychange', stop)
    window.addEventListener('blur', stop)
    window.addEventListener('pagehide', stop)
    return () => {
      watch.forEach(key => document.removeEventListener(key, onAction, true))
      clearInterval(tick)
      window.removeEventListener('blur', stop)
      window.removeEventListener('pagehide', stop)
      document.removeEventListener('visibilitychange', stop)
      stop()
    }
  }, [owner, activityId, scope])
}

// Engines without elapsed-time events supply no playback evidence. Ignore their wall time.
export function speechProgress(owner: string | undefined, activityId: string) {
  let previous = 0, last = 0
  return (seconds: number) => {
    const endMs = Date.now()
    const elapsed = Math.round(seconds * 1000)
    if (last && !document.hidden && document.hasFocus() && owner && elapsed > previous && endMs > last && endMs - last < 5000) {
      void personalRequest(owner, 'activity-time', {
        requestId: crypto.randomUUID(), activityId, mode: 'playback',
        startMs: last, endMs, progressMs: elapsed - previous,
      }).catch(() => {})
    }
    last = !document.hidden && document.hasFocus() ? endMs : 0
    previous = elapsed
  }
}
