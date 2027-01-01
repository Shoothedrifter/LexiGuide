import { clientHeaders } from '../../../shared/client-headers'

export type Role = 'teacher' | 'student' | 'parent'
export type Kind = 'reading' | 'writing' | 'words' | 'check'
export interface Seat { role: Role; token: string; name: string }
export interface Submission { text: string; subject?: string; at: number }
export interface TurnIn {
  version: number
  history?: Submission[]
  feedback: string
  latest: Submission | null
  shared?: boolean
  attempt?: string
  report?: string
}
export interface LibraryItem { id: string; title: string; text: string }
export interface Work {
  pack?: string
  writingTask?: string
  material?: LibraryItem; rubricSource?: LibraryItem
  id: string; title: string; prompt: string; due: string; rubric: string; kind: Kind
  pupils: Record<string, TurnIn>
}
export interface CheckPreview { pack: string; title: string; content: string }
export interface View { checkPreview?: CheckPreview; classroomId?: string; materials?: LibraryItem[]; rubrics?: LibraryItem[]; role: Role; name: string; roster?: Record<string, string>; notes?: Record<string, string>; work: Work[] }
export async function demoRequest<T>(token: string | null, body?: object): Promise<T> {
  const response = await fetch('/api/demo-classrooms' + (token ? '/view' : ''), {
    method: body ? 'POST' : 'GET', cache: 'no-store',
    headers: { ...clientHeaders(!!body), ...(token ? { 'X-Demo-Classroom': token } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await response.json()
  if (!response.ok) throw Error(data.error?.message ?? 'Could not open the demo classroom.')
  return data
}
