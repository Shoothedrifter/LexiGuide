import { useLayoutEffect, useRef, useState } from 'react'
import type { Command, Reading } from '../components/EvidenceReading/reading-api'
import {
  canTime, completedStep, pauseStats, pauseThreshold, pipAction, recentDurations, shouldPrompt,
  type PauseChoice,
} from '../lib/pip-policy'

interface Options {
  learner: string
  attempt: string
  reading: Reading | null
  blocked: boolean
  playing: boolean
  recording: boolean
  transcribing: boolean
}

function historyFor(key: string) {
  try { return recentDurations(JSON.parse(sessionStorage.getItem(key) ?? '[]')) }
  catch { return [] }
}

// Keep only durations for this tab. Never send these or an in-progress interval to the profile.
function stepKey(scope: string, attempt: string, reading: Reading | null) {
  if (!reading || reading.checking || reading.help.independent || reading.help.level === 1
    || (reading.stage !== 'evidence' && reading.stage !== 'reason')) return null
  return [scope, attempt, reading.index, reading.stage].join('.')
}

export function useReadingPause({ learner, attempt, reading, blocked, playing, recording, transcribing }: Options) {
  const scope = 'lexiguide.pip.v1.' + learner
  const snoozeKey = scope + '.snooze'
  const key = stepKey(scope, attempt, reading)
  const stage = reading?.stage
  const fresh = reading?.version === 0
  const action = pipAction(reading)
  const [offeredFor, setOfferedFor] = useState<string | null>(null)
  const reset = useRef<(() => void) | null>(null)
  const startedStep = useRef<string | null>(null)
  const timing = useRef<{ key: string; valid: boolean; elapsed: number; since: number | null } | null>(null)

  useLayoutEffect(() => {
    setOfferedFor(null)
    if (!key) {
      timing.current = null
      return
    }
    if (timing.current?.key !== key) {
      // A resumed step has no known start, even if the learner refreshed before the first answer.
      const openedKey = scope + '.opened.' + attempt
      const valid = startedStep.current === key || (fresh && !sessionStorage.getItem(openedKey))
      if (fresh) sessionStorage.setItem(openedKey, '1')
      startedStep.current = null
      timing.current = { key, valid, elapsed: 0, since: null }
    }
    const sample = timing.current
    const stats = pauseStats(historyFor(scope + '.' + stage))
    let focused = document.hasFocus()
    let timeout: number | undefined
    let showing = false
    const eligible = () => canTime({
      visible: document.visibilityState === 'visible', focused, blocked, playing, recording, transcribing,
      dialogOpen: !!document.querySelector('dialog[open], [role="dialog"]:not([hidden])'),
    })

    // Input resets the idle clock only. The completion sample accumulates all active intervals.
    function resetIdle() {
      window.clearTimeout(timeout)
      showing = false
      setOfferedFor(null)
      if (sample.since === null || !action || stats.samples < 3) return
      const idleSince = Date.now()
      const snoozedUntil = Number(sessionStorage.getItem(snoozeKey)) || 0
      const delay = Math.max(pauseThreshold(stats.medianMs) + 1, snoozedUntil - idleSince)
      timeout = window.setTimeout(() => {
        const now = Date.now()
        if (shouldPrompt({ ...stats, now, idleMs: now - idleSince, snoozedUntil, eligible: eligible() })) {
          showing = true
          setOfferedFor(key)
        }
      }, delay)
    }
    function stop() {
      if (sample.since !== null) sample.elapsed += Date.now() - sample.since
      sample.since = null
      resetIdle()
    }
    function sync() {
      if (eligible()) {
        if (sample.since === null) {
          sample.since = Date.now()
          resetIdle()
        }
      } else if (sample.since !== null) stop()
    }
    const focus = () => { focused = document.hasFocus(); sync() }
    const blur = () => { focused = false; sync() }
    const activity = (event: Event) => {
      if (showing && event instanceof KeyboardEvent && (event.key === 'Tab' || event.key === 'Shift')) return
      if (event.target instanceof Element && event.target.closest('.pip-prompt')
        && !(event instanceof KeyboardEvent && event.key === 'Escape')) return
      resetIdle()
    }
    // A textarea's delayed change on blur would remove Pip between pointerdown and click.
    const inputs = ['input', 'keydown', 'pointerdown', 'wheel', 'touchmove']
    reset.current = resetIdle
    window.addEventListener('focus', focus)
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', sync)
    for (const event of inputs) document.addEventListener(event, activity, { passive: true })
    const dialogs = new MutationObserver(sync)
    dialogs.observe(document.body, { subtree: true, childList: true, attributeFilter: ['open', 'hidden', 'role'] })
    sync()
    return () => {
      dialogs.disconnect()
      window.removeEventListener('focus', focus)
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', sync)
      for (const event of inputs) document.removeEventListener(event, activity)
      reset.current = null
      stop()
    }
  }, [scope, snoozeKey, attempt, key, stage, fresh, action, blocked, playing, recording, transcribing])

  function completed(command: Command, updated: Reading) {
    if (!reading || reading.report !== updated.report || reading.version !== command.version
      || updated.version !== command.version + 1) return
    const step = completedStep(reading, command, updated)
    const sample = timing.current
    if (step && sample?.valid && sample.key === key) {
      const elapsed = sample.elapsed + (sample.since === null ? 0 : Date.now() - sample.since)
      sample.valid = false
      const storageKey = scope + '.' + step
      sessionStorage.setItem(storageKey, JSON.stringify(recentDurations([...historyFor(storageKey), elapsed])))
    }
    if (step === 'evidence' || (command.action === 'next' && !reading.checking && updated.index === reading.index + 1)) {
      startedStep.current = stepKey(scope, attempt, updated)
    }
  }

  function dismiss(choice: PauseChoice) {
    if (choice === 'thinking') sessionStorage.setItem(snoozeKey, String(Date.now() + 90_000))
    reset.current?.()
  }

  return { action: key && offeredFor === key ? action : null, completed, dismiss }
}
