import type { SessionResponse } from '../shared/contracts.ts'
import type { StoragePort } from '../src/lib/pending-request.ts'
export function response(): SessionResponse {
  return { session: { sessionId: '11111111-1111-4111-8111-111111111111', studentRef: 'stu-test', version: 1, phase: 'chat', goal: { type: 'reading', text: 'Find the main idea' }, taskId: 'reading-01', confidenceBefore: 3, confidenceAfter: null, difficulty: 'standard', turns: [{ id: 'a1', role: 'ai', content: 'What do you think?', at: '2026-12-11T00:00:00Z' }], reflections: [], timeCapAt: '2026-12-11T00:20:00Z', timeCapReached: false, source: 'fallback' } }
}
export function memoryStorage(): StoragePort & { values: Map<string, string> } {
  const values = new Map<string, string>()
  return { values, getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value) }, removeItem: (key) => { values.delete(key) } }
}
