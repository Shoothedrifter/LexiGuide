/**
 * 应用状态机（会话流编排）
 * 依据：functions_uxui_specs.md §4 Session Flow（14 步）
 *
 * welcome → goal-type → goal-detail → confidence → chat → reflection → done
 * 会话 20 分钟封顶（15 学习 + 5 反思，前端软提醒，不做倒计时动画）
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { createLLM, type ChatTurn } from '../lib/llm'
import type { LearningTask, TaskType } from '../lib/tasks'
import { TASKS } from '../lib/tasks'
import {
  appendMessage,
  appendReflection,
  loadStudent,
  saveSession,
  saveStudent,
  updateSession,
  type SessionRecord,
  type Student,
  REFLECTION_QUESTIONS,
} from '../lib/store'
import { useDifficulty } from './useDifficulty'

export type Screen =
  | 'welcome'
  | 'goal-type'
  | 'goal-detail'
  | 'confidence'
  | 'chat'
  | 'reflection'
  | 'done'

export const CONFIDENCE_SCALE = [1, 2, 3, 4, 5] as const

/** 20 分钟会话上限（毫秒） */
const SESSION_CAP_MS = 20 * 60 * 1000

export interface ChatMessage extends ChatTurn {
  id: string
}

export function useApp() {
  const [student, setStudent] = useState<Student | null>(() => loadStudent())
  const [screen, setScreen] = useState<Screen>('welcome')
  const [goalType, setGoalType] = useState<TaskType | null>(null)
  const [goalText, setGoalText] = useState('')
  const [task, setTask] = useState<LearningTask | null>(null)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [confidenceBefore, setConfidenceBefore] = useState(3)
  const [sessionStart, setSessionStart] = useState<number | null>(null)
  const [timeCapReached, setTimeCapReached] = useState(false)
  const [sessionRecord, setSessionRecord] = useState<SessionRecord | null>(null)
  const [reflectionIndex, setReflectionIndex] = useState(0)
  const [busy, setBusy] = useState(false) // AI 生成中

  const llm = useRef(createLLM())
  const { difficulty, record, simplifyNow } = useDifficulty()

  /* ---------- 学生档案 ---------- */
  const ensureStudent = useCallback((name: string, grade: string) => {
    const s = saveStudent(name, grade)
    setStudent(s)
    return s
  }, [])

  /* ---------- 流程推进 ---------- */
  const startSession = useCallback(() => {
    setScreen('goal-type')
    setGoalType(null)
    setGoalText('')
    setTask(null)
    setMessages([])
    setReflectionIndex(0)
    setTimeCapReached(false)
    setConfidenceBefore(3)
  }, [])

  const chooseGoalType = useCallback((t: TaskType) => {
    setGoalType(t)
    setTask(TASKS[t][0]) // MVP：每类内置 1 个任务
    setScreen('goal-detail')
  }, [])

  const confirmGoal = useCallback((text: string) => {
    setGoalText(text)
    setScreen('confidence')
  }, [])

  /* confidence → chat：建档入库，发起 AI 开场 */
  const beginChat = useCallback(
    async (confidence: number) => {
      if (!student || !task) return
      setConfidenceBefore(confidence)
      const rec: SessionRecord = {
        sessionId: `ses-${Date.now().toString(36)}`,
        studentId: student.studentId,
        date: new Date().toISOString(),
        goalType: task.type,
        goalText,
        duration: 0,
        confidenceBefore: confidence,
        confidenceAfter: 0,
        difficulty: 'standard',
        completed: false,
      }
      saveSession(rec)
      setSessionRecord(rec)
      setSessionStart(Date.now())
      setScreen('chat')

      // AI 开场（读任务 + 第一问）
      setBusy(true)
      const res = await llm.current.respond({
        task,
        goalText,
        difficulty: 'standard',
        history: [],
      })
      setBusy(false)
      const msg: ChatMessage = { id: `m-${Date.now()}`, role: 'ai', content: res.text }
      setMessages([msg])
      if (sessionRecordId.current) {
        appendMessage({
          sessionId: sessionRecordId.current,
          role: 'ai',
          content: res.text,
          wasCorrect: null,
        })
      }
    },
    [student, task, goalText]
  )

  // 会话 id 引用（beginChat 闭包安全）
  const sessionRecordId = useRef<string | null>(null)
  useEffect(() => {
    sessionRecordId.current = sessionRecord?.sessionId ?? null
  }, [sessionRecord])

  /* ---------- 学生发言 ---------- */
  const sendStudent = useCallback(
    async (text: string) => {
      const t = text.trim()
      if (!t || !task || busy) return
      const stuMsg: ChatMessage = { id: `m-${Date.now()}`, role: 'student', content: t }
      setMessages((prev) => [...prev, stuMsg])
      if (sessionRecordId.current) {
        appendMessage({
          sessionId: sessionRecordId.current,
          role: 'student',
          content: t,
          wasCorrect: null,
        })
      }
      setBusy(true)
      const history: ChatTurn[] = [...messages, stuMsg].map(({ role, content }) => ({ role, content }))
      const res = await llm.current.respond({ task, goalText, difficulty, history })
      const { changed, to } = record(res.wasCorrect)
      if (sessionRecord && changed) {
        updateSession({ ...sessionRecord, difficulty: to })
      }
      setBusy(false)
      const aiMsg: ChatMessage = { id: `m-${Date.now()}-ai`, role: 'ai', content: res.text }
      setMessages((prev) => [...prev, aiMsg])
      if (sessionRecordId.current) {
        appendMessage({
          sessionId: sessionRecordId.current,
          role: 'ai',
          content: res.text,
          wasCorrect: res.wasCorrect,
        })
      }
    },
    [task, busy, messages, goalText, difficulty, record, sessionRecord]
  )

  /* ---------- I don't understand ---------- */
  const dontUnderstand = useCallback(() => {
    simplifyNow()
    void sendStudent("I don't understand.") // 触发简化路径（不计对错）
  }, [simplifyNow, sendStudent])

  /* ---------- 会话封顶（20 分钟，无倒计时动画） ---------- */
  useEffect(() => {
    if (screen !== 'chat' || !sessionStart || timeCapReached) return
    const remaining = SESSION_CAP_MS - (Date.now() - sessionStart)
    if (remaining <= 0) {
      setTimeCapReached(true)
      return
    }
    const timer = window.setTimeout(() => setTimeCapReached(true), remaining)
    return () => window.clearTimeout(timer)
  }, [screen, sessionStart, timeCapReached])

  /* ---------- 结束会话 → 反思 ---------- */
  const endSession = useCallback(() => {
    setScreen('reflection')
    setReflectionIndex(0)
  }, [])

  /* ---------- 反思提交 ---------- */
  const submitReflection = useCallback(
    (response: string) => {
      if (!sessionRecordId.current) return
      appendReflection(
        sessionRecordId.current,
        REFLECTION_QUESTIONS[reflectionIndex],
        response.trim()
      )
      if (reflectionIndex < REFLECTION_QUESTIONS.length - 1) {
        setReflectionIndex((i) => i + 1)
      } else {
        // 全部完成：落库
        if (sessionRecord) {
          const durationMin = sessionStart
            ? Math.max(1, Math.round((Date.now() - sessionStart) / 60000))
            : 20
          updateSession({
            ...sessionRecord,
            duration: durationMin,
            completed: true,
          })
        }
        setScreen('done')
      }
    },
    [reflectionIndex, sessionRecord, sessionStart]
  )

  /* ---------- done：置信度后测 + 返回 ---------- */
  const finishWithConfidence = useCallback(
    (confidenceAfter: number) => {
      if (sessionRecord) {
        updateSession({ ...sessionRecord, confidenceAfter, completed: true })
      }
      setScreen('welcome')
      setSessionRecord(null)
      setSessionStart(null)
    },
    [sessionRecord]
  )

  return {
    student,
    ensureStudent,
    screen,
    setScreen,
    goalType,
    goalText,
    task,
    messages,
    busy,
    difficulty,
    timeCapReached,
    confidenceBefore,
    reflectionIndex,
    sessionRecord,
    startSession,
    chooseGoalType,
    confirmGoal,
    beginChat,
    sendStudent,
    dontUnderstand,
    endSession,
    submitReflection,
    finishWithConfidence,
  }
}
