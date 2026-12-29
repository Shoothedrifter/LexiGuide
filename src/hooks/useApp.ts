/** 会话由服务端掌握；浏览器仅提交动作、恢复快照和同步本地仪表盘。 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../../shared/contracts.ts'
import type { CreateSessionInput, MaterialCitation, MaterialSessionSource, SessionResponse, SessionSnapshot } from '../../shared/contracts.ts'
import type { TaskType } from '../../shared/tasks.ts'
import { TASKS } from '../../shared/tasks.ts'
import { loadStudent, saveStudent, type Student } from '../lib/store.ts'
import { createApi } from '../lib/api.ts'
import {
  loadActive, saveActive, clearActive, loadPending, savePending, clearPending, recoverPending,
  loadMaterialPending, saveMaterialPending, clearMaterialPending, recoverMaterialPending,
  type MaterialPendingOperation, type PendingOperation,
} from '../lib/pending-request.ts'
import { sessionView, shouldAcceptSnapshot, type Screen } from '../lib/session-view.ts'
import { syncSessionResponse } from '../lib/session-sync.ts'

export type { Screen } from '../lib/session-view.ts'
export const CONFIDENCE_SCALE = [1, 2, 3, 4, 5] as const
export interface ChatMessage { id: string; role: 'ai' | 'student'; content: string; citations?: MaterialCitation[] }
interface MaterialDraft { source: MaterialSessionSource; ocrReviewed?: true }
const ERROR_MESSAGE = 'Something went wrong. Please try again.'

export function useApp() {
  const [student, setStudent] = useState<Student | null>(() => loadStudent())
  const studentRef = useRef(student)
  const [screen, setScreen] = useState<Screen>('welcome')
  const [goalType, setGoalType] = useState<TaskType | null>(null)
  const [goalText, setGoalText] = useState('')
  const [task, setTask] = useState<(typeof TASKS)[TaskType][number] | null>(null)
  const [materialDraft, setMaterialDraft] = useState<MaterialDraft | null>(null)
  const [snapshot, setSnapshot] = useState<SessionSnapshot | null>(null)
  const [autoReadTurn, setAutoReadTurn] = useState<ChatMessage | null>(null)
  const current = useRef<SessionSnapshot | null>(null)
  const [working, setWorking] = useState(true)
  const busyRef = useRef(false)
  const [hasPending, setHasPending] = useState(false)
  const pendingRef = useRef<PendingOperation | MaterialPendingOperation | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [timeCapReached, setTimeCapReached] = useState(false)
  const api = useRef(createApi())
  const epoch = useRef(0)
  const mounted = useRef(true)
  const memoryRecovery = useRef(new Map<string, string>())

  // 写入失败继续保留内存恢复点，但仍抛错并提示，不能声称刷新后一定可恢复。
  const storage = useRef({
    getItem(key: string) { return memoryRecovery.current.get(key) ?? window.localStorage.getItem(key) },
    setItem(key: string, value: string) {
      memoryRecovery.current.set(key, value)
      window.localStorage.setItem(key, value)
    },
    removeItem(key: string) {
      window.localStorage.removeItem(key)
      memoryRecovery.current.delete(key)
    },
  })

  const clearOperation = useCallback(() => {
    clearPending(storage.current)
    clearMaterialPending(storage.current)
    pendingRef.current = null
    setHasPending(false)
  }, [])

  const accept = useCallback((response: SessionResponse, token: number, announce = false) => {
    if (!mounted.current || token !== epoch.current) return
    const s = response.session
    const guestMaterial = Boolean(s.learningSource && s.studentRef === null)
    const profileId = studentRef.current?.studentId
    if (!guestMaterial && s.studentRef !== profileId) throw new Error('This session belongs to another profile')
    if (!shouldAcceptSnapshot(current.current, s)) throw new Error('A newer session snapshot is already displayed')
    saveActive(storage.current, s.sessionId)
    // 先完成可重做的本地同步，再解除 pending；任一步失败仍能用服务端固化记录恢复。
    if (!guestMaterial && (!profileId || !syncSessionResponse(response, profileId, storage.current))) throw new Error('Could not sync this session')
    const view = sessionView(response)
    const previous = current.current
    const tutor = announce && s.phase === 'chat'
      ? s.turns.filter((turn) => turn.role === 'ai').at(-1)
      : undefined
    const alreadyDisplayed = previous?.sessionId === s.sessionId && previous.turns.some((turn) => turn.id === tutor?.id)
    setAutoReadTurn(tutor && !alreadyDisplayed ? tutor : null)
    current.current = s
    setSnapshot(s)
    setTask(view.task)
    setMaterialDraft(null)
    setGoalType(s.goal.type)
    setGoalText(s.goal.text)
    setScreen(view.screen)
    setTimeCapReached(s.timeCapReached)
    clearOperation()
    if (s.phase === 'done') {
      clearActive(storage.current)
      current.current = null
      setSnapshot(null)
    }
    setError(null)
  }, [clearOperation])

  const run = useCallback(async (job: (token: number) => Promise<void>) => {
    if (busyRef.current) return
    busyRef.current = true
    setWorking(true)
    const token = epoch.current
    try {
      await job(token)
    } catch (err) {
      if (token !== epoch.current || !mounted.current) return
      const pending = pendingRef.current
      if (err instanceof ApiError && err.status === 404) {
        try {
          const material = current.current?.learningSource || (pending && 'kind' in pending)
          clearActive(storage.current)
          clearOperation()
          current.current = null
          setSnapshot(null)
          setAutoReadTurn(null)
          setMaterialDraft(null)
          setScreen('welcome')
          setError(material
            ? 'Your material session is no longer available. Open your schoolwork to start again.'
            : 'This session has expired. Please start a new session.')
        } catch { setError(ERROR_MESSAGE) }
      } else {
        // 可确认未提交的终态冲突只对齐，不自动换版本后重发旧意图。
        if (err instanceof ApiError && ['VERSION_CONFLICT', 'INVALID_PHASE', 'REFLECTION_INDEX_CONFLICT', 'BAD_REQUEST'].includes(err.code)) {
          try {
            if (pending?.sessionId) accept(await api.current(`/api/sessions/${encodeURIComponent(pending.sessionId)}`), token)
            else clearOperation()
          } catch { /* 对齐失败时保留原 pending 供明确重试。 */ }
        }
        setError(ERROR_MESSAGE)
      }
    } finally {
      busyRef.current = false
      if (mounted.current && token === epoch.current) setWorking(false)
    }
  }, [accept, clearOperation])

  const resume = useCallback(() => run(async (token) => {
    const pending = pendingRef.current ?? loadMaterialPending(storage.current) ?? loadPending(storage.current)
    if (pending) {
      pendingRef.current = pending
      setHasPending(true)
      if ('kind' in pending) {
        if (pending.studentRef !== null && pending.studentRef !== studentRef.current?.studentId) throw new Error('Pending session belongs to another profile')
        const { response, committed } = await recoverMaterialPending(pending, api.current)
        if (response) accept(response, token)
        else {
          clearOperation()
          setScreen('welcome')
        }
        if (!committed) setError(pending.sessionId
          ? 'Your last change was not saved. Please enter it again.'
          : 'Your guided session was not started. Open your schoolwork and try again.')
      } else {
        if (pending.studentRef !== studentRef.current?.studentId) throw new Error('Pending session belongs to another profile')
        accept(await recoverPending(pending, api.current), token)
      }
      return
    }
    const id = loadActive(storage.current)
    if (id) accept(await api.current(`/api/sessions/${encodeURIComponent(id)}`), token)
    else setError(null)
  }), [accept, clearOperation, run])

  useEffect(() => {
    mounted.current = true
    void resume()
    return () => { mounted.current = false }
  }, [resume])

  const perform = useCallback((
    path: string,
    body: Record<string, unknown>,
    sessionId?: string,
    materialOperation?: MaterialPendingOperation['operation'],
  ) => run(async (token) => {
    if (pendingRef.current || loadPending(storage.current) || loadMaterialPending(storage.current)) throw new Error('A request is still pending')
    const requestId = String(body.requestId)
    const profileId = studentRef.current?.studentId
    let pending: PendingOperation | MaterialPendingOperation
    if (materialOperation) {
      pending = { kind: 'material', operation: materialOperation, requestId, body, sessionId, studentRef: current.current?.studentRef ?? (sessionId ? null : profileId ?? null) }
    } else {
      if (!profileId) return
      pending = { path, body, requestId, studentRef: profileId, ...(sessionId ? { sessionId } : {}) }
    }
    pendingRef.current = pending
    setHasPending(true)
    if ('kind' in pending) saveMaterialPending(storage.current, pending)
    else savePending(storage.current, pending)
    accept(await api.current(path, { method: 'POST', body }), token, true)
  }), [run, accept])

  const ensureStudent = useCallback((name: string, grade: string) => {
    const profile = saveStudent(name, grade)
    studentRef.current = profile
    setStudent(profile)
    return profile
  }, [])

  const chooseGoalType = useCallback((type: TaskType) => {
    setGoalType(type)
    setTask(TASKS[type][0])
    setScreen('goal-detail')
  }, [])
  const startSession = useCallback((type?: TaskType) => {
    if (busyRef.current || pendingRef.current || current.current) return
    epoch.current += 1
    setSnapshot(null)
    setAutoReadTurn(null)
    setGoalText('')
    setMaterialDraft(null)
    setTimeCapReached(false)
    setError(null)
    if (type) chooseGoalType(type)
    else {
      setGoalType(null)
      setTask(null)
      setScreen('goal-type')
    }
  }, [chooseGoalType])
  const startMaterialSession = useCallback((draft: MaterialDraft) => {
    if (busyRef.current || pendingRef.current || current.current) return false
    epoch.current += 1
    setSnapshot(null)
    setAutoReadTurn(null)
    setGoalType('reading')
    setGoalText('')
    setTask(null)
    setMaterialDraft(draft)
    setTimeCapReached(false)
    setError(null)
    setScreen('goal-detail')
    return true
  }, [])
  const cancelMaterialSession = useCallback(() => {
    if (busyRef.current || pendingRef.current) return false
    setMaterialDraft(null)
    setGoalText('')
    setScreen('welcome')
    setError(null)
    return true
  }, [])
  const confirmGoal = useCallback((text: string) => { setGoalText(text); setScreen('confidence') }, [])
  const beginChat = useCallback((confidenceBefore: number) => {
    if (materialDraft) {
      const input: CreateSessionInput = {
        requestId: crypto.randomUUID(), goalType: 'reading', goalText, confidenceBefore,
        studentRef: studentRef.current?.studentId ?? null,
        ...materialDraft,
      }
      return perform('/api/sessions', { ...input }, undefined, 'create')
    }
    if (!studentRef.current || !task) return
    const input: CreateSessionInput = { requestId: crypto.randomUUID(), goalType: task.type, goalText, taskId: task.id, confidenceBefore, studentRef: studentRef.current.studentId }
    return perform('/api/sessions', { ...input })
  }, [task, materialDraft, goalText, perform])
  const action = useCallback((operation: Exclude<MaterialPendingOperation['operation'], 'create'>, fields: Record<string, unknown> = {}) => {
    const s = current.current
    if (!s || busyRef.current || pendingRef.current) return
    return perform(`/api/sessions/${encodeURIComponent(s.sessionId)}/${operation}`, {
      requestId: crypto.randomUUID(), expectedVersion: s.version, ...fields,
    }, s.sessionId, s.learningSource ? operation : undefined)
  }, [perform])
  const sendStudent = useCallback((text: string) => {
    if (current.current?.phase !== 'chat' || !text.trim()) return
    return action('turns', { text: text.trim() })
  }, [action])
  const dontUnderstand = useCallback(() => { if (current.current?.phase === 'chat') void action('turns', { action: 'dont-understand' }) }, [action])
  const endSession = useCallback(() => { if (current.current?.phase === 'chat') void action('end') }, [action])
  const submitReflection = useCallback((answer: string) => {
    if (current.current?.phase !== 'reflection') return
    void action('reflection', { questionIndex: current.current.reflections.length, answer: answer.trim() })
  }, [action])
  const finishWithConfidence = useCallback((confidenceAfter: number) => { void action('finish', { confidenceAfter }) }, [action])

  useEffect(() => {
    if (screen !== 'chat' || !snapshot?.timeCapAt) return
    const remaining = Date.parse(snapshot.timeCapAt) - Date.now()
    if (remaining <= 0) { setTimeCapReached(true); return }
    const timer = window.setTimeout(() => setTimeCapReached(true), remaining)
    return () => window.clearTimeout(timer)
  }, [screen, snapshot?.timeCapAt])

  return {
    student, ensureStudent, screen, setScreen, goalType, goalText, task, sessionId: snapshot?.sessionId ?? null,
    materialDraft, learningSource: snapshot?.learningSource, startMaterialSession, cancelMaterialSession,
    messages: (snapshot?.turns ?? []) as ChatMessage[],
    autoReadTurn,
    busy: working || hasPending, working, error, retry: resume,
    difficulty: snapshot?.difficulty ?? 'standard', timeCapReached,
    confidenceBefore: snapshot?.confidenceBefore ?? 3,
    reflectionIndex: snapshot?.reflections.length ?? 0,
    sessionRecord: null, startSession, chooseGoalType, confirmGoal, beginChat,
    sendStudent, dontUnderstand, endSession, submitReflection, finishWithConfidence,
  }
}
