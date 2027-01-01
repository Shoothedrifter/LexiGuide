import { clientHeaders } from '../../shared/client-headers'

export type Activity = 'reading' | 'reading-long' | 'words' | 'writing' | 'speaking'
export type Multiple = 'interests' | 'difficulties' | 'preferences'
export type Profile = {
  alias: string
  grade: 'F1' | 'F2' | 'F3'
  minutes?: number
  goal?: Exclude<Activity, 'reading-long'>
} & Partial<Record<Multiple, string[]>>
type Copy = { en: string; zh: string }
export type Question = { question: Copy; text: string; options: (string | Copy)[] }
export type Progress = {
  activityId?: string
  source: 'starting-check'
  revision: 'start.v1'
  version: number
  status: 'draft' | 'submitted' | 'skipped'
  step: number
  responses: string[]
  submitted: string[] | null
  suggestion: Copy | null
}
export type LearnerData = {
  learnerId: string
  profile: Profile | null
  version: number
  checks: Partial<Record<Activity, Question[]>>
  progress: Partial<Record<Activity, Progress>>
}
export type Change =
  | { profile: Profile }
  | { activity: Activity; responses: string[]; status: Progress['status'] | 'cancel' }

export class SyncError extends Error {
  constructor(public status: number) { super('Learner sync failed') }
}

// Personal work stays in memory until the student explicitly confirms a response.
// A stale tab must fail closed if a different account has replaced the cookie.
export async function syncLearner(learnerId: string, update?: { base: LearnerData; change: Change }) {
  let path = '/api/me/profile'
  let body
  if (update) {
    const { base, change } = update
    if (base.learnerId !== learnerId) throw new SyncError(404)
    if ('activity' in change) {
      const { activity, responses, status } = change
      path = '/api/me/progress/' + activity
      body = { expectedVersion: base.progress[activity]?.version ?? 0, source: 'starting-check',
        revision: 'start.v1', status, step: responses.length, responses }
    } else {
      body = { expectedVersion: base.version, profile: change.profile }
    }
  }
  const response = await fetch(path, {
    method: update ? 'PUT' : 'GET', cache: 'no-store',
    headers: { ...clientHeaders(!!body), 'X-LexiGuide-Owner': learnerId },
    body: body && JSON.stringify(body),
  })
  if (!response.ok) throw new SyncError(response.status)
  const data: LearnerData = await response.json()
  if (data.learnerId !== learnerId) throw new SyncError(404)
  return data
}

// Never enumerate local storage or inspect another student's, guest's or classroom work.
// Only compatible first questions from the old personal checks can be carried over.
function oldKey(owner: string, activity: Activity) {
  return 'lexiguide.starting-check.' + owner + '.' + activity
}

export function hasOldDraft(owner: string, activity: Activity) {
  try {
    return ['writing', 'reading', 'words'].includes(activity)
      && localStorage.getItem(oldKey(owner, activity)) !== null
  } catch { return false }
}

export function claimDraft(owner: string, activity: Activity, first: Question) {
  if (!hasOldDraft(owner, activity)) return
  try {
    const key = oldKey(owner, activity)
    const raw = localStorage.getItem(key)
    if (!raw) return
    const old = JSON.parse(raw)
    const answer = old.revision ?? old.answer
    if (typeof answer !== 'string' || !answer.trim()) return
    const option = first.options.indexOf(answer)
    const values = activity === 'writing'
      ? answer.trim().split(/(?<=[.!?。！？])\s+/u)
      : option >= 0 ? ['abc'[option]] : []
    if (!values.length || values.length > 3 || values.some(v => v.length > 500)) return
    return { values, remove() {
      try { if (localStorage.getItem(key) === raw) localStorage.removeItem(key) } catch { /* Storage disabled */ }
    } }
  } catch { return }
}
