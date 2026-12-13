/** 前后端共享契约；持久化实体禁止直接发给浏览器。 */
export type TaskType = 'reading' | 'writing' | 'vocabulary' | 'speaking'
export type Difficulty = 'standard' | 'harder' | 'simpler'
export type Assessment = 'correct' | 'incorrect' | 'unclear'
export type MessageSource = 'model' | 'repaired' | 'fallback'
export type SessionPhase = 'chat' | 'reflection' | 'done'
export interface MaterialSessionSource {
  kind: 'material'
  materialId: string
  revision: number
  pageNumber: number
  segmentIds: string[]
  instructionSegmentId?: string
}
export interface MaterialCitation {
  materialId: string
  revision: number
  pageNumber: number
  segmentId: string
  order: number
}
/** Resolved for the tutor at runtime. Session files and public snapshots only keep references. */
export interface MaterialEvidence {
  source: MaterialSessionSource
  passages: Array<{ citation: MaterialCitation; text: string }>
  instruction?: { citation: MaterialCitation; text: string }
}
export interface SessionRecord {
  sessionId: string
  studentId: string
  date: string
  goalType: TaskType
  goalText: string
  duration: number
  confidenceBefore: number
  confidenceAfter: number
  difficulty: Difficulty
  completed: boolean
}
export interface Turn {
  id: string
  role: 'ai' | 'student'
  content: string
  at: string
  assessment?: Assessment
  source?: MessageSource
  citations?: MaterialCitation[]
}
export interface GuardRecord {
  at: string
  source: MessageSource
  reasons: string[]
  assessment?: Assessment
  [key: string]: unknown
}
export interface ReflectionAnswer {
  questionIndex: number
  question: string
  answer: string
}
export interface RequestReceipt {
  requestId: string
  operation: string
  payloadHash: string
  committedVersion: number
  at: string
}
export interface SessionState {
  schemaVersion: 1 | 2
  sessionId: string
  version: number
  creationRequestId: string
  creationPayloadHash: string
  studentRef: string | null
  phase: SessionPhase
  goal: { type: TaskType; text: string }
  taskId: string
  learningSource?: MaterialSessionSource
  materialOwnerId?: string
  confidenceBefore: number
  confidenceAfter: number | null
  difficulty: Difficulty
  streak: number
  turns: Turn[]
  guardLog: GuardRecord[]
  reflections: ReflectionAnswer[]
  receipts: RequestReceipt[]
  record: SessionRecord | null
  chatStartedAt: string | null
  chatEndedAt: string | null
  timeCapMinutes: number
  maxTurns: number
  lastUpdatedAt: string
}
export interface SessionSnapshot {
  sessionId: string
  studentRef: string | null
  version: number
  phase: SessionPhase
  goal: { type: TaskType; text: string }
  taskId: string
  learningSource?: MaterialSessionSource
  confidenceBefore: number
  confidenceAfter: number | null
  difficulty: Difficulty
  turns: Array<Pick<Turn, 'id' | 'role' | 'content' | 'at' | 'citations'>>
  reflections: ReflectionAnswer[]
  timeCapAt: string | null
  timeCapReached: boolean
  source: MessageSource | null
}
export interface RequestStatus { requestId: string; committedVersion: number }
export interface SessionResponse {
  session: SessionSnapshot
  record?: SessionRecord
  requestStatus?: RequestStatus | null
}
interface CreateSessionBase {
  requestId: string
  goalText: string
  confidenceBefore: number
  studentRef: string | null
}
export type CreateSessionInput = CreateSessionBase & (
  | { goalType: TaskType; taskId: string; source?: never; ocrReviewed?: never }
  | { goalType: 'reading'; taskId?: never; source: MaterialSessionSource; ocrReviewed?: true }
)
export interface VersionedInput { requestId: string; expectedVersion: number }
export type TurnInput = VersionedInput & ({ text: string; action?: never } | { action: 'dont-understand'; text?: never })
export interface ReflectionInput extends VersionedInput { questionIndex: number; answer: string }
export interface FinishInput extends VersionedInput { confidenceAfter: number }
export type SessionOperation =
  | { operation: 'turns'; input: TurnInput }
  | { operation: 'end'; input: VersionedInput }
  | { operation: 'reflection'; input: ReflectionInput }
  | { operation: 'finish'; input: FinishInput }
export type ErrorCode = 'BAD_REQUEST' | 'FORBIDDEN' | 'NOT_FOUND' | 'SESSION_BUSY' | 'VERSION_CONFLICT' | 'IDEMPOTENCY_CONFLICT' | 'INVALID_PHASE' | 'REFLECTION_INDEX_CONFLICT' | 'PAYLOAD_TOO_LARGE' | 'RATE_LIMITED' | 'INTERNAL_ERROR' | 'UPSTREAM_ERROR' | 'UPSTREAM_TIMEOUT'
export interface ApiErrorBody { error: { code: ErrorCode; message: string }; currentVersion?: number }
export class ApiError extends Error {
  status: number
  code: ErrorCode
  currentVersion?: number
  constructor(status: number, code: ErrorCode, message: string, currentVersion?: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.currentVersion = currentVersion
  }
}
