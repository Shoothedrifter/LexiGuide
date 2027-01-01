export type PipAction = 'hint' | 'frame' | 'step'
export type PauseChoice = 'thinking' | 'help'
export type PauseStep = 'evidence' | 'reason'

export function recentDurations(history: unknown): number[] {
  if (!Array.isArray(history)) return []
  return history.filter(ms => Number.isFinite(ms) && ms > 0).slice(-9)
}

export function pauseStats(history: unknown) {
  const sorted = recentDurations(history).sort((a, b) => a - b)
  const samples = sorted.length
  const mid = Math.floor(samples / 2)
  const medianMs = !samples ? 0 : samples % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
  return { samples, medianMs }
}

export const pauseThreshold = (medianMs: number) => Math.max(45_000, 2 * medianMs)

interface Pause {
  eligible: boolean
  samples: number
  medianMs: number
  idleMs: number
  now: number
  snoozedUntil: number
}

export function shouldPrompt(p: Pause) {
  return p.eligible && p.samples >= 3 && p.medianMs > 0 && p.now >= p.snoozedUntil
    && p.idleMs > pauseThreshold(p.medianMs)
}

interface Activity {
  visible: boolean
  focused: boolean
  playing: boolean
  recording: boolean
  transcribing: boolean
  blocked: boolean
  dialogOpen: boolean
}

export function canTime(a: Activity) {
  return a.visible && a.focused && !a.playing && !a.recording && !a.transcribing && !a.blocked && !a.dialogOpen
}

interface Support {
  stage: string
  checking: boolean
  hints: readonly unknown[]
  hintLimit: number
  frame: unknown
  help: { level: number; independent: boolean; frame: boolean }
}

export function pipAction(reading: Support | null): PipAction | null {
  if (!reading || reading.checking || reading.help.independent || reading.help.level === 1) return null
  if (reading.stage === 'evidence' && reading.hints.length < reading.hintLimit) return 'hint'
  if (reading.stage === 'reason') return reading.help.frame && !reading.frame ? 'frame' : 'step'
  return null
}

interface Step {
  stage: string
  version: number
  index: number
  checking: boolean
  report: string
}

export function completedStep(before: Step, command: { version: number; action: string },
  after: Step & { outcome: string | null }): PauseStep | null {
  if (before.checking || after.checking || before.report !== after.report || before.index !== after.index
    || command.version !== before.version || after.version !== before.version + 1) return null
  if (command.action === 'pick' && before.stage === 'evidence'
    && after.stage === 'reason' && after.outcome === 'matched') return 'evidence'
  if (command.action === 'reason' && before.stage === 'reason'
    && after.stage === 'resolved' && after.outcome === 'accepted') return 'reason'
  return null
}
