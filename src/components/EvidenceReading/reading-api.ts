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

const attemptKey = () => 'lexiguide.city.v1.' + (loadStudent()?.studentId ?? 'demo')
export function lastCityCompletion() {
  try { return localStorage.getItem(attemptKey() + '.completedAt') }
  catch { return null }
}
export function rememberCityCompletion(attempt: string, completedAt: string) {
  if (localStorage.getItem(attemptKey()) === attempt) localStorage.setItem(attemptKey() + '.completedAt', completedAt)
}

export function currentAttempt(fresh = false) {
  const existing = localStorage.getItem(attemptKey())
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
