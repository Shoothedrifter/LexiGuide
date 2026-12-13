import type { SessionState, SessionSnapshot } from '../../shared/contracts.ts'
/** 白名单序列化，内部评分、回执与草稿永不出服务器。 */
export function toSnapshot(state: SessionState, now: string): SessionSnapshot {
  const timeCapAt = state.chatStartedAt ? new Date(Date.parse(state.chatStartedAt) + state.timeCapMinutes * 60000).toISOString() : null
  return {
    sessionId: state.sessionId, studentRef: state.studentRef, version: state.version, phase: state.phase,
    goal: { ...state.goal }, taskId: state.taskId, confidenceBefore: state.confidenceBefore, confidenceAfter: state.confidenceAfter,
    ...(state.learningSource ? { learningSource: structuredClone(state.learningSource) } : {}),
    difficulty: state.difficulty,
    turns: state.turns.map(({ id, role, content, at, citations }) => ({ id, role, content, at,
      ...(citations ? { citations: citations.map(({ materialId, revision, pageNumber, segmentId, order }) =>
        ({ materialId, revision, pageNumber, segmentId, order })) } : {}) })),
    reflections: state.reflections.map(item => ({ ...item })), timeCapAt,
    timeCapReached: !!timeCapAt && Date.parse(now) >= Date.parse(timeCapAt),
    source: [...state.turns].reverse().find(item => item.role === 'ai')?.source ?? null,
  }
}
