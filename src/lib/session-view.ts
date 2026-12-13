import type { SessionResponse, SessionSnapshot } from '../../shared/contracts.ts'
import { TASKS } from '../../shared/tasks.ts'
export type Screen = 'welcome' | 'goal-type' | 'goal-detail' | 'confidence' | 'chat' | 'reflection' | 'done'
export function shouldAcceptSnapshot(current: SessionSnapshot | null, incoming: SessionSnapshot): boolean {
  return current === null || (current.sessionId === incoming.sessionId && incoming.version >= current.version)
}
export function sessionView(response: SessionResponse) {
  const session = response.session
  const task = session.learningSource ? null : TASKS[session.goal.type].find((item) => item.id === session.taskId)
  if (task === undefined) throw new Error('Unknown learning task')
  const screen: Screen = session.phase === 'chat' ? 'chat' : session.phase === 'done' ? 'welcome' : session.reflections.length === 3 ? 'done' : 'reflection'
  return { screen, task, reflectionIndex: session.reflections.length, messages: session.turns }
}
