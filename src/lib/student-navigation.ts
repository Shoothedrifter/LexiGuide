import type { TaskType } from '../../shared/tasks'

export const activityRoute: Record<TaskType | 'all', string> = {
  reading: '#read-city', writing: '#write/goal', vocabulary: '#words/goal', speaking: '#speak/goal', all: '#activities',
}

// Keep the caller on the destination entry, so Back also works after a refresh.
export function studentRoute() {
  return window.location.hash || '#student-home'
}

export function isPracticePage(hash: string) {
  return /^#(?:practice|check)(?:\/|$)/.test(hash)
}
export function isMePage(hash: string) {
  return /^#me(?:\/|$)/.test(hash)
}

export function subscribeRoute(update: () => void) {
  window.addEventListener('hashchange', update)
  return () => window.removeEventListener('hashchange', update)
}

export function navigate(hash: string, replace = false) {
  const from = studentRoute()
  if (window.location.hash === hash) return
  const fromMe = isPracticePage(hash) && (isMePage(from) || (isPracticePage(from) && history.state?.practiceFromMe))
  const state = { ...(replace ? {} : { studentFrom: from }), ...(fromMe ? { practiceFromMe: true } : {}) }
  const url = (location.pathname === '/materials' || location.pathname === '/materials/' ? '/' : location.pathname) + location.search + hash
  if (replace) history.replaceState(state, '', url)
  else history.pushState(state, '', url)
  window.dispatchEvent(new HashChangeEvent('hashchange'))
  window.scrollTo(0, 0)
}

export function backTo(fallback: string) {
  if (history.state?.studentFrom) history.back()
  else navigate(fallback, true)
}
