import { clientHeaders } from '../../../shared/client-headers'
import { loadStudent } from '../../lib/store'

export type Lang = 'en' | 'zh'
export type Copy = Record<Lang, string>
export type Sentence = { id: string; paragraph: number; text: string }
export type Action = 'pick' | 'hint' | 'reason' | 'skip' | 'next'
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
  question: Copy | null
  hints: Copy[]
  hintLimit: number
  picks: { id: string; matched: boolean }[]
  reason: string
  outcome: string | null
}
export interface ReadingEvent {
  seq: number
  question: number
  action: Action
  value: string
  outcome: string
  at: string
}
export interface Report {
  title: string
  version: number
  sentences: Sentence[]
  questions: Copy[]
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
