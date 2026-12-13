import type { SessionResponse } from '../../shared/contracts.ts'
import type { StoragePort } from './pending-request.ts'
interface LocalReflection { reflectionId: string; sessionId: string; questionIndex?: number; question: string; response: string }
function readArray<T>(storage: StoragePort, key: string): T[] {
  const raw = storage.getItem(key)
  if (raw === null) return []
  const parsed = JSON.parse(raw) as unknown
  if (!Array.isArray(parsed)) throw new Error('Local learning history is invalid')
  return parsed as T[]
}
/** 同步每一步均可重做，部分写入后失败仍保留恢复指针。 */
export function syncSessionResponse(response: SessionResponse, studentId: string, storage: StoragePort): boolean {
  const { session, record } = response
  if (session.studentRef !== studentId) return false
  if (!session.learningSource) {
    const reflections = readArray<LocalReflection>(storage, 'lexiguide.reflections')
    for (const answer of session.reflections) {
      const item: LocalReflection = { reflectionId: `${session.sessionId}:${answer.questionIndex}`, sessionId: session.sessionId, questionIndex: answer.questionIndex, question: answer.question, response: answer.answer }
      const index = reflections.findIndex((r) => r.sessionId === session.sessionId && (r.questionIndex === answer.questionIndex || r.reflectionId === item.reflectionId))
      if (index >= 0) reflections[index] = item
      else reflections.push(item)
    }
    storage.setItem('lexiguide.reflections', JSON.stringify(reflections))
  }
  if (record) {
    if (record.studentId !== studentId || record.sessionId !== session.sessionId) throw new Error('Session history belongs to a different profile')
    const records = readArray<NonNullable<SessionResponse['record']>>(storage, 'lexiguide.sessions')
    const index = records.findIndex((r) => r.sessionId === record.sessionId)
    // Keep metrics for the dashboard without syncing private goals or free-text reflections.
    const dashboardRecord = session.learningSource ? {
      sessionId: record.sessionId,
      studentId: record.studentId,
      date: record.date,
      goalType: record.goalType,
      goalText: 'Guided reading',
      duration: record.duration,
      confidenceBefore: record.confidenceBefore,
      confidenceAfter: record.confidenceAfter,
      difficulty: record.difficulty,
      completed: record.completed,
    } : record
    if (index >= 0) records[index] = dashboardRecord
    else records.push(dashboardRecord)
    storage.setItem('lexiguide.sessions', JSON.stringify(records))
  }
  return true
}
