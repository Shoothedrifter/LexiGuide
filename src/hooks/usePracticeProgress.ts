import { useSyncExternalStore } from 'react'

function subscribe(refresh: () => void) {
  window.addEventListener('storage', refresh)
  window.addEventListener('practiceprogress', refresh)
  window.addEventListener('pageshow', refresh)
  return () => {
    window.removeEventListener('storage', refresh)
    window.removeEventListener('practiceprogress', refresh)
    window.removeEventListener('pageshow', refresh)
  }
}

export function usePracticeProgress<T>(key: string | null, initial: T) {
  const read = () => key ? localStorage.getItem(key) : null
  const stored = useSyncExternalStore(subscribe, read)
  const progress: T = stored === null ? initial : JSON.parse(stored)
  function save(next: T) {
    if (!key) return
    // An older question can still be on screen as another tab advances.
    if (read() === stored) localStorage.setItem(key, JSON.stringify(next))
    window.dispatchEvent(new Event('practiceprogress'))
  }
  return [progress, save] as const
}
