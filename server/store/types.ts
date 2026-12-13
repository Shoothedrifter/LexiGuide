import type { SessionState } from '../../shared/contracts.ts'
export interface SessionStore {
  initialize(): Promise<void>
  get(id: string): Promise<SessionState | null>
  save(state: SessionState): Promise<void>
  findByCreationRequestId(requestId: string, materialOwnerId?: string): Promise<SessionState | null>
  delete(id: string): Promise<void>
  cleanup(): Promise<number>
  withLock<T>(key: string, action: () => Promise<T>): Promise<T>
}
