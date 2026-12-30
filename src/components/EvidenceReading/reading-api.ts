import { clientHeaders } from '../../../shared/client-headers'
import { loadStudent } from '../../lib/store'

export type Lang = 'en' | 'zh'
export type Copy = Record<Lang, string>
export type Sentence = { id: string; paragraph: number; text: string }
export type Level = 1 | 2 | 3 | 4
export type Action = 'pick' | 'hint' | 'reason' | 'skip' | 'next' | 'more' | 'less' | 'accept' | 'keep' | 'undo'
  | 'use-help' | 'start-check' | 'skip-check' | 'translate' | 'frame' | 'listen'
export const levelName: Record<Level, Copy> = {
  1: { en: 'Exam-ready', zh: '獨立' }, 2: { en: 'Light', zh: '輕量' },
  3: { en: 'Guided', zh: '引導' }, 4: { en: 'Full', zh: '完整' },
}
export interface CheckResult {
  status: 'not-started' | 'in-progress' | 'correct' | 'incorrect' | 'assisted' | 'skipped'
  finished: boolean
  denominator: number
  numerator: number
  transfer: 'before-pick' | 'after-pick' | null
}
export interface Help {
  level: Level
  undo: Level | null
  suggestion: { target: Level; reason: 'more-support' | 'two-successes' } | null
  listen: boolean
  chinese: boolean
  frame: boolean
  independent: boolean
}
export type Command = { requestId: string; version: number; action: Action; value: string }
export interface Reading {
  title: string
  report: string
  completedAt: string | null
  version: number
  sentences: Sentence[]
  stage: 'evidence' | 'reason' | 'resolved' | 'done'
  index: number
  total: number
  help: Help
  checking: boolean
  check: CheckResult
  frame: Copy | null
  offeredHint: Copy | null
  question: { en: string; zh?: string } | null
  hints: Copy[]
  hintLimit: number
  picks: { id: string; matched: boolean }[]
  reason: string
  outcome: string | null
}
export interface ReadingEvent {
  suggestion?: NonNullable<Help['suggestion']>
  offeredOn?: number
  seq: number
  question: number
  action: Action
  value: string
  outcome: string
  at: string
}
export interface Report {
  title: string
  checkTitle: string
  version: number
  sentences: Sentence[]
  questions: Copy[]
  check: CheckResult
  practiceTotal: number
  events: ReadingEvent[]
}

const attemptKey = (id = loadStudent()?.studentId ?? 'demo') => 'lexiguide.city.v1.' + id
const guestTabKey = 'lexiguide.city.guest-in-this-tab'

export function markGuestReading(attempt: string) {
  if (!loadStudent()) sessionStorage.setItem(guestTabKey, attempt)
}

export function guestReadingInTab() {
  const id = sessionStorage.getItem(guestTabKey)
  return id && id === localStorage.getItem(attemptKey('demo')) ? id : null
}

export function keepGuestReading(studentId: string, attempt: string) {
  if (attempt !== guestReadingInTab() || localStorage.getItem(attemptKey(studentId))) return
  localStorage.setItem(attemptKey(studentId), attempt)
  const guestKey = attemptKey('demo')
  // Preserve this attempt's completion only. An earlier reading may also
  // have supplied the guest's last-completion timestamp.
  const completed = sessionStorage.getItem('lexiguide.city.completed.' + attempt)
  if (completed) localStorage.setItem(attemptKey(studentId) + '.completedAt', completed)
  localStorage.removeItem(guestKey)
  localStorage.removeItem(guestKey + '.completedAt')
  sessionStorage.removeItem(guestTabKey)
}
export function lastCityCompletion() {
  try { return localStorage.getItem(attemptKey() + '.completedAt') }
  catch { return null }
}
export function rememberCityCompletion(attempt: string, completedAt: string) {
  if (localStorage.getItem(attemptKey()) === attempt) {
    localStorage.setItem(attemptKey() + '.completedAt', completedAt)
    if (!loadStudent()) sessionStorage.setItem('lexiguide.city.completed.' + attempt, completedAt)
  }
}

export function existingAttempt() {
  return localStorage.getItem(attemptKey())
}

type ReadingPosition = Pick<Reading, 'stage' | 'index' | 'total' | 'checking' | 'version'>
const positionKey = (attempt: string) => 'lexiguide.city.progress.' + attempt

export function lastReadingPosition(attempt: string | null): ReadingPosition | null {
  try { return attempt ? JSON.parse(localStorage.getItem(positionKey(attempt)) ?? 'null') : null }
  catch { return null }
}

export function rememberReadingPosition(attempt: string, { stage, index, total, checking, version }: ReadingPosition) {
  if ((lastReadingPosition(attempt)?.version ?? -1) < version) {
    localStorage.setItem(positionKey(attempt), JSON.stringify({ stage, index, total, checking, version }))
  }
}

export function readingShortcutLabel() {
  const attempt = existingAttempt()
  if (!attempt) return 'Start reading'
  const reading = lastReadingPosition(attempt)
  if (!reading) return 'Continue reading'
  if (reading.checking) return 'Continue independent question'
  return reading.stage === 'done' ? 'View completed reading' : 'Continue question ' + (reading.index + 1)
}

export function currentAttempt(fresh = false) {
  const existing = existingAttempt()
  if (existing && !fresh) return existing
  const id = crypto.randomUUID()
  localStorage.setItem(attemptKey(), id)
  return id
}

export class ReadingError extends Error {
  constructor(public status: number, message: string) { super(message) }
}
export async function request<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/evidence-reading/' + path, {
    method: body === undefined ? 'GET' : 'POST', headers: clientHeaders(body !== undefined),
    body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', signal,
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new ReadingError(response.status, data?.error?.message ?? 'Could not connect. Please try again.')
  }
  return response.json()
}
