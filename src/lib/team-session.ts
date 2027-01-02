import { clientHeaders } from '../../shared/client-headers.ts'

const signedOut = 'lexiguide-team-signed-out'

export function teamSessionEnabled() {
  return !!document.querySelector('meta[name="lexiguide-team"][content="enabled"]')
}

export function watchTeamSession() {
  if (!teamSessionEnabled()) return
  // The demo has several independent HTTP clients. Only the team's own
  // challenge should redirect them, never classroom or learner permissions.
  const send = window.fetch.bind(window)
  window.fetch = async (...args) => {
    const response = await send(...args)
    if (response.status === 401 && response.headers.get('X-LexiGuide-Team-Auth') === 'required'
        && response.url.startsWith(window.location.origin + '/api/')) {
      window.location.reload()
    }
    return response
  }
  window.addEventListener('storage', event => {
    if (event.key === signedOut && event.newValue) window.location.reload()
  })
  // A document restored by Back/Forward may have missed the storage event.
  window.addEventListener('pageshow', event => {
    if (event.persisted) void window.fetch('/api/health', { cache: 'no-store' }).catch(() => {})
  })
}

export async function signOutOfTeam() {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 15000)
  try {
    const response = await window.fetch('/api/team/logout', {
      method: 'POST', headers: clientHeaders(true), credentials: 'same-origin',
      body: '{}', signal: controller.signal,
    })
    if (!response.ok || (await response.json())?.ok !== true) throw Error('Sign out failed')
    // A timestamp only. Session cookies stay inaccessible to JavaScript.
    try { window.localStorage.setItem(signedOut, String(Date.now())) } catch { /* Storage unavailable */ }
    window.location.reload()
  } finally {
    clearTimeout(timeout)
  }
}
