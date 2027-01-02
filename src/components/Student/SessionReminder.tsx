import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocale } from '../../lib/locale'
import { apiRequest, ReadingError } from '../EvidenceReading/reading-api'
import './SessionReminder.css'

type Session = { nowMs: number; expiresMs: number; absoluteExpiresMs: number | null }
type Props = { owner: string; onExpired: () => void; onChanged: () => void; onLogout: () => void }
type Warning = { seconds: number; capped: boolean }
const WARN_MS = 5 * 60_000
const THROTTLE_MS = 30_000

export function SessionReminder({ owner, onExpired, onChanged, onLogout }: Props) {
  const { t } = useLocale()
  const dialog = useRef<HTMLDialogElement>(null)
  const extend = useRef<() => void>()
  const [warning, setWarning] = useState<Warning | null>(null)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    const updates = typeof BroadcastChannel === 'function' ? new BroadcastChannel('pilot-session-clock') : null
    let deadline = 0
    let capped = false
    let lastRenewal = -Infinity
    let timer: number
    let request: AbortController | undefined
    let renewing = false
    let queuedCheck = false
    let stopped = false

    // Use elapsed wall time, including time spent asleep. Don't rely on a
    // browser timer firing every second, or on the device matching server UTC.
    function tick() {
      window.clearTimeout(timer)
      if (stopped || !deadline) return
      const left = deadline - Date.now()
      if (left <= 0) {
        // Another tab might have renewed while this one was suspended.
        // Shield the workspace until the server confirms the shared cookie.
        setWarning({ seconds: 0, capped })
        if (!request) void sync(false)
        return
      }
      const soon = left <= WARN_MS
      setWarning(soon ? { seconds: Math.ceil(left / 1000), capped } : null)
      timer = window.setTimeout(tick, soon ? Math.min(left, 1000) : Math.min(left - WARN_MS, 60_000))
    }

    async function sync(renew: boolean, manual = false) {
      if (stopped) return
      if (request) {
        if (!renew) { queuedCheck = true; return }
        if (renewing) return
        request.abort()
      }
      if (renew && (capped || (deadline && Date.now() >= deadline))) return
      const controller = new AbortController()
      request = controller
      renewing = renew
      const started = Date.now()
      if (renew) lastRenewal = started
      if (manual) setPending(true)
      const timeout = window.setTimeout(() => controller.abort(), 10_000)
      try {
        const result = await apiRequest<Session>(renew ? '/api/auth/session/renew' : '/api/auth/session',
          renew ? {} : undefined, controller.signal, { owner })
        if (stopped || request !== controller) return
        const { nowMs, expiresMs, absoluteExpiresMs } = result
        if (!Number.isFinite(expiresMs - nowMs) || expiresMs <= nowMs) { onExpired(); return }
        const end = Math.min(expiresMs, absoluteExpiresMs ?? Infinity)
        capped = absoluteExpiresMs !== null && end === absoluteExpiresMs
        deadline = started + end - nowMs
        if (deadline <= Date.now()) { onExpired(); return }
        setFailed(false)
        tick()
        if (renew) updates?.postMessage('check')
      } catch (error) {
        if (stopped || request !== controller) return
        if (error instanceof ReadingError && error.status === 404) { onChanged(); return }
        if (error instanceof ReadingError && error.status === 401) { onExpired(); return }
        if (deadline && Date.now() >= deadline) { onExpired(); return }
        if (manual) setFailed(true)
        if (!deadline) {
          window.clearTimeout(timer)
          timer = window.setTimeout(check, 15_000)
        }
      } finally {
        window.clearTimeout(timeout)
        if (!stopped && request === controller) {
          request = undefined
          renewing = false
          if (manual) setPending(false)
          if (queuedCheck) { queuedCheck = false; void sync(false) }
        }
      }
    }

    function check() { void sync(false) }
    function wake() {
      if (document.hidden) return
      tick()
      if (!request) check()
    }
    function activity(event: Event) {
      if (!event.isTrusted || document.hidden || !deadline || capped || dialog.current?.open) return
      if (event instanceof KeyboardEvent && (event.repeat || event.ctrlKey || event.altKey || event.metaKey ||
          ['Shift', 'Alt', 'Control', 'Meta', 'Tab', 'Escape'].includes(event.key))) return
      const now = Date.now()
      if (now >= deadline) { tick(); return }
      if (now - lastRenewal >= THROTTLE_MS) void sync(true)
    }

    // Never infer activity from fetches, focus, tab switches or countdown ticks.
    const events = ['click', 'keydown', 'input', 'wheel', 'touchmove']
    for (const name of events) document.addEventListener(name, activity, { passive: true })
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    updates?.addEventListener('message', check)
    extend.current = () => void sync(true, true)
    check()
    return () => {
      stopped = true
      window.clearTimeout(timer)
      request?.abort()
      updates?.close()
      for (const name of events) document.removeEventListener(name, activity)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
    }
  }, [owner, onExpired, onChanged])

  const show = warning && !(dismissed && warning.capped && warning.seconds > 0)
  useLayoutEffect(() => {
    if (!show) return
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [show])

  if (!show || !warning) return null
  const { seconds, capped } = warning
  return <dialog ref={dialog} className="session-reminder" aria-labelledby="session-heading"
    aria-describedby="session-message session-clock" onCancel={event => {
      event.preventDefault()
      if (capped && seconds > 0) setDismissed(true)
    }}>
    {!seconds ? <h2 id="session-heading" role="status">{t('Checking your session…', '正在核對登入狀態…')}</h2> : <>
      <h2 id="session-heading">{capped ? t('Sign in again soon', '即將需要重新登入')
        : t('Your session ends soon', '登入即將到期')}</h2>
      <p id="session-message">{capped
        ? t('The 8-hour limit is almost up. Save your work now. You’ll need to log in again.',
          '快到 8 小時的登入上限了。請先儲存進度，時間到了就要重新登入。')
        : t('Stay signed in to continue your work.', '選擇保持登入即可繼續。')}</p>
      <p id="session-clock" role="timer">{t('Time left', '剩餘時間')} <strong>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</strong></p>
      {failed && <p role="alert">{t('Could not extend your session. Check your connection and try again.',
        '未能延長登入時間。請檢查網絡後再試。')}</p>}
      <div>
        <button type="button" disabled={pending} onClick={() => capped ? setDismissed(true) : extend.current?.()}>
          {capped ? t('Keep working', '繼續使用') : t('Stay signed in', '保持登入')}
        </button>
        <button type="button" onClick={onLogout}>{t('Sign out now', '立即登出')}</button>
      </div>
    </>}
  </dialog>
}
