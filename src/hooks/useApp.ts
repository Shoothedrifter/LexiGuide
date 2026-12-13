/** 会话由服务端掌握；浏览器仅提交动作、恢复快照和同步本地仪表盘。 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '../../shared/contracts.ts'
import type { CreateSessionInput, SessionResponse, SessionSnapshot } from '../../shared/contracts.ts'
import type { TaskType } from '../../shared/tasks.ts'
import { TASKS } from '../../shared/tasks.ts'
import { loadStudent, saveStudent, type Student } from '../lib/store.ts'
import { createApi } from '../lib/api.ts'
import { loadActive, saveActive, clearActive, loadPending, savePending, clearPending, recoverPending, type PendingOperation } from '../lib/pending-request.ts'
import { sessionView, shouldAcceptSnapshot, type Screen } from '../lib/session-view.ts'
import { syncSessionResponse } from '../lib/session-sync.ts'

export type { Screen } from '../lib/session-view.ts'
export const CONFIDENCE_SCALE = [1, 2, 3, 4, 5] as const
export interface ChatMessage { id: string; role: 'ai' | 'student'; content: string }
const ERROR_MESSAGE = 'Something went wrong. Please try again.'

export function useApp() {
  const [student, setStudent] = useState<Student | null>(() => loadStudent())
  const studentRef = useRef(student)
  const [screen, setScreen] = useState<Screen>('welcome')
  const [goalType, setGoalType] = useState<TaskType | null>(null)
  const [goalText, setGoalText] = useState('')
  const [task, setTask] = useState<(typeof TASKS)[TaskType][number] | null>(null)
  const [snapshot, setSnapshot] = useState<SessionSnapshot | null>(null)
  const [autoReadTurn, setAutoReadTurn] = useState<ChatMessage | null>(null)
  const current = useRef<SessionSnapshot | null>(null)
  const [working, setWorking] = useState(true)
  const busyRef = useRef(false)
  const [hasPending, setHasPending] = useState(false)
  const pendingRef = useRef<PendingOperation | null>(null)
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

  const accept = useCallback((response: SessionResponse, token: number, announce = false) => {
    if (!mounted.current || token !== epoch.current) return
    const s = response.session
    if (s.studentRef !== studentRef.current?.studentId) throw new Error('This session belongs to another profile')
    if (!shouldAcceptSnapshot(current.current, s)) throw new Error('A newer session snapshot is already displayed')
    saveActive(storage.current, s.sessionId)
    // 先完成可重做的本地同步，再解除 pending；任一步失败仍能用服务端固化记录恢复。
    if (!syncSessionResponse(response, studentRef.current.studentId, storage.current)) throw new Error('Could not sync this session')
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
    setGoalType(s.goal.type)
    setGoalText(s.goal.text)
    setScreen(view.screen)
    setTimeCapReached(s.timeCapReached)
    clearPending(storage.current)
    pendingRef.current = null
    setHasPending(false)
    if (s.phase === 'done') {
      clearActive(storage.current)
      current.current = null
      setSnapshot(null)
    }
    setError(null)
  }, [])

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
          clearActive(storage.current)
          clearPending(storage.current)
          pendingRef.current = null
          current.current = null
          setSnapshot(null)
          setAutoReadTurn(null)
          setHasPending(false)
          setScreen('welcome')
          setError('This session has expired. Please start a new session.')
        } catch { setError(ERROR_MESSAGE) }
      } else {
        // 可确认未提交的终态冲突只对齐，不自动换版本后重发旧意图。
        if (err instanceof ApiError && ['VERSION_CONFLICT', 'INVALID_PHASE', 'REFLECTION_INDEX_CONFLICT', 'BAD_REQUEST'].includes(err.code)) {
          try {
            if (pending?.sessionId) accept(await api.current(`/api/sessions/${encodeURIComponent(pending.sessionId)}`), token)
            else { clearPending(storage.current); pendingRef.current = null; setHasPending(false) }
          } catch { /* 对齐失败时保留原 pending 供明确重试。 */ }
        }
        setError(ERROR_MESSAGE)
      }
    } finally {
      busyRef.current = false
      if (mounted.current && token === epoch.current) setWorking(false)
    }
  }, [accept])

  const resume = useCallback(() => run(async (token) => {
    const pending = pendingRef.current ?? loadPending(storage.current)
    if (pending) {
      pendingRef.current = pending
      setHasPending(true)
      if (pending.studentRef !== studentRef.current?.studentId) throw new Error('Pending session belongs to another profile')
      accept(await recoverPending(pending, api.current), token)
      return
    }
    const id = loadActive(storage.current)
    if (id) accept(await api.current(`/api/sessions/${encodeURIComponent(id)}`), token)
    else setError(null)
  }), [accept, run])

  useEffect(() => {
    mounted.current = true
    void resume()
    return () => { mounted.current = false }
  }, [resume])

  const perform = useCallback((path: string, body: Record<string, unknown>, sessionId?: string) => run(async (token) => {
    if (pendingRef.current || loadPending(storage.current)) throw new Error('A request is still pending')
    const profile = studentRef.current
    if (!profile) return
    const pending: PendingOperation = { path, body, requestId: String(body.requestId), studentRef: profile.studentId, ...(sessionId ? { sessionId } : {}) }
    pendingRef.current = pending
    setHasPending(true)
    savePending(storage.current, pending)
    accept(await api.current(path, { method: 'POST', body }), token, true)
  }), [run, accept])

  const ensureStudent = useCallback((name: string, grade: string) => {
    const profile = saveStudent(name, grade)
    studentRef.current = profile
    setStudent(profile)
    return profile
  }, [])

  const startSession = useCallback(() => {
    if (busyRef.current || pendingRef.current || current.current) return
    epoch.current += 1
    setSnapshot(null)
    setAutoReadTurn(null)
    setGoalType(null)
    setGoalText('')
    setTask(null)
    setTimeCapReached(false)
    setError(null)
    setScreen('goal-type')
  }, [])
  const chooseGoalType = useCallback((type: TaskType) => { setGoalType(type); setTask(TASKS[type][0]); setScreen('goal-detail') }, [])
  const confirmGoal = useCallback((text: string) => { setGoalText(text); setScreen('confidence') }, [])
  const beginChat = useCallback((confidenceBefore: number) => {
    if (!studentRef.current || !task) return
    const input: CreateSessionInput = { requestId: crypto.randomUUID(), goalType: task.type, goalText, taskId: task.id, confidenceBefore, studentRef: studentRef.current.studentId }
    return perform('/api/sessions', { ...input })
  }, [task, goalText, perform])
  const action = useCallback((operation: string, fields: Record<string, unknown> = {}) => {
    const s = current.current
    if (!s || busyRef.current || pendingRef.current) return
    return perform(`/api/sessions/${encodeURIComponent(s.sessionId)}/${operation}`, { requestId: crypto.randomUUID(), expectedVersion: s.version, ...fields }, s.sessionId)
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
