import { clientHeaders } from '../../../shared/client-headers'
import { loadStudent } from '../../lib/store'

import { cityLesson, readingLessons, type ReadingLesson } from '../../lib/reading-lessons'

export type Lang = 'en' | 'zh'
export type Copy = Record<Lang, string>
export type Sentence = { id: string; paragraph: number; text: string }
export type Level = 1 | 2 | 3 | 4
export type Action = 'pick' | 'hint' | 'reason' | 'skip' | 'next' | 'more' | 'less' | 'accept' | 'keep' | 'undo'
  | 'use-help' | 'start-check' | 'skip-check' | 'translate' | 'frame' | 'listen' | 'gloss' | 'clarify' | 'pause-choice'
export type ClarifyKind = 'question' | 'word' | 'step'
type Clarification = { seq: number } & (
  { kind: 'word' } | { kind: 'question' | 'step'; text: Copy }
)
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
  locked?: boolean
  ceiling?: Level
  supportVersion?: number
  skill?: string
  policyVersion: string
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
  checkAvailable: boolean
  pack: string
  title: string
  report: string
  reviewed?: { number: number; question: string; sentence: string; reason: string; hints: number }[]
  completedAt: string | null
  version: number
  sentences: Sentence[]
  stage: 'evidence' | 'reason' | 'resolved' | 'done'
  index: number
  total: number
  help: Help
  checking: boolean
  check: CheckResult
  clarification?: Clarification | null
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
  previews?: { question: number; after: number }[]
  support?: string
  policyVersion: string
  pack: string
  title: string
  checkTitle: string | null
  version: number
  sentences: Sentence[]
  questions: { en: string; zh?: string }[]
  check: CheckResult
  practiceTotal: number
  events: ReadingEvent[]
}

const owner = () => loadStudent()?.studentId ?? 'demo'
const attemptKey = (lesson: ReadingLesson, id = owner()) =>
  (lesson.id === cityLesson.id ? 'lexiguide.city.v1.' : 'lexiguide.reading.' + lesson.pack + '.') + id
const guestTabKey = (lesson: ReadingLesson) => lesson.id === cityLesson.id
  ? 'lexiguide.city.guest-in-this-tab' : 'lexiguide.reading.guest-in-this-tab.' + lesson.pack
const recentKey = (id = owner()) => 'lexiguide.reading.recent.' + id

export function recentLesson(id = owner()) {
  return readingLessons.find(lesson => lesson.pack === localStorage.getItem(recentKey(id))) ?? cityLesson
}

export function markPersonalReading(lesson: ReadingLesson, attempt: string) {
  localStorage.setItem(recentKey(), lesson.pack)
  if (!loadStudent()) sessionStorage.setItem(guestTabKey(lesson), attempt)
}

export function guestReadingInTab(lesson: ReadingLesson) {
  const id = sessionStorage.getItem(guestTabKey(lesson))
  return id && id === localStorage.getItem(attemptKey(lesson, 'demo')) ? id : null
}

export function keepGuestReading(studentId: string, lesson: ReadingLesson, attempt: string) {
  const destination = attemptKey(lesson, studentId)
  if (attempt !== guestReadingInTab(lesson) || localStorage.getItem(destination)) return
  localStorage.setItem(destination, attempt)
  if (recentLesson('demo') === lesson) localStorage.setItem(recentKey(studentId), lesson.pack)
  const completed = sessionStorage.getItem('lexiguide.city.completed.' + attempt)
  if (completed) localStorage.setItem(destination + '.completedAt', completed)
  const guestKey = attemptKey(lesson, 'demo')
  localStorage.removeItem(guestKey)
  localStorage.removeItem(guestKey + '.completedAt')
  sessionStorage.removeItem(guestTabKey(lesson))
}
export function lastCompletion(lesson: ReadingLesson) {
  return localStorage.getItem(attemptKey(lesson) + '.completedAt')
}
export function rememberCompletion(lesson: ReadingLesson, attempt: string, completedAt: string) {
  if (existingAttempt(lesson) === attempt) {
    localStorage.setItem(attemptKey(lesson) + '.completedAt', completedAt)
    if (!loadStudent()) sessionStorage.setItem('lexiguide.city.completed.' + attempt, completedAt)
  }
}
export function existingAttempt(lesson: ReadingLesson) {
  return localStorage.getItem(attemptKey(lesson))
}

type ReadingPosition = Pick<Reading, 'stage' | 'index' | 'total' | 'checking' | 'version'> & { check?: CheckResult }
const positionKey = (attempt: string) => 'lexiguide.city.progress.' + attempt

export function lastReadingPosition(attempt: string | null): ReadingPosition | null {
  try { return attempt ? JSON.parse(localStorage.getItem(positionKey(attempt)) ?? 'null') : null }
  catch { return null }
}

export function rememberReadingPosition(attempt: string, { stage, index, total, checking, version, check }: ReadingPosition) {
  const old = lastReadingPosition(attempt)
  if (!old || old.version < version || (old.version === version && !old.check && check)) {
    localStorage.setItem(positionKey(attempt), JSON.stringify({ stage, index, total, checking, version, check }))
  }
}

export function readingShortcutLabel(lesson: ReadingLesson, lang: Lang = 'en') {
  const zh = lang === 'zh'
  const attempt = existingAttempt(lesson)
  if (!attempt) return zh ? '開始閱讀' : 'Start reading'
  const reading = lastReadingPosition(attempt)
  if (!reading) return zh ? '繼續閱讀' : 'Continue reading'
  if (reading.checking) return zh ? '繼續獨立題' : 'Continue independent question'
  if (zh) return reading.stage === 'done' ? '回看已完成的閱讀' : '繼續第 ' + (reading.index + 1) + ' 題'
  return reading.stage === 'done' ? 'View completed reading' : 'Continue question ' + (reading.index + 1)
}

export function currentAttempt(lesson: ReadingLesson, fresh = false) {
  const existing = existingAttempt(lesson)
  if (existing && !fresh) return existing
  const id = crypto.randomUUID()
  localStorage.setItem(attemptKey(lesson), id)
  return id
}

export class ReadingError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message) }
}
export async function request<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  return apiRequest<T>('/api/evidence-reading/' + path, body, signal)
}

export async function apiRequest<T>(path: string, body?: unknown, signal?: AbortSignal,
  { method, owner }: { method?: 'PUT'; owner?: string | null } = {}): Promise<T> {
  const response = await fetch(path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'), headers: clientHeaders(body !== undefined, owner),
    body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', signal,
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new ReadingError(response.status, data?.error?.message ?? 'Could not connect. Please try again.', data?.error?.code)
  }
  return response.json()
}
