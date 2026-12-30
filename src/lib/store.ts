/**
 * LexiGuide 数据层
 * 依据：functions_uxui_specs.md §7 数据模型（Students/Sessions/Messages/Reflections/Settings 五表）
 *
 * MVP：localStorage 实现（原型阶段不收集真实未成年学生数据，用测试账号）
 * Supabase 迁移就绪：接口不变，换 Store 实现即可。
 * 注意：难度计数器 ±3 与 confidence_before/after 已按 specs 建模。
 */

import { REFLECTION_QUESTIONS } from '../../shared/reflection.ts'
import type { TaskType } from '../../shared/contracts.ts'
import { isVoiceName, type VoiceName } from './tts.ts'

/* ---------- 类型（对应五表） ---------- */

export interface Student {
  studentId: string
  name: string
  grade: string // Form 1-6
  createdAt: string
}

export interface SessionRecord {
  sessionId: string
  studentId: string
  date: string
  goalType: TaskType
  goalText: string
  duration: number // 分钟
  confidenceBefore: number // 1-5
  confidenceAfter: number // 1-5
  difficulty: 'standard' | 'harder' | 'simpler'
  completed: boolean
}

export interface MessageRecord {
  messageId: string
  sessionId: string
  role: 'ai' | 'student'
  content: string
  timestamp: string
  wasCorrect: boolean | null
}

export interface ReflectionRecord {
  reflectionId: string
  sessionId: string
  questionIndex?: number
  question: string
  response: string
}

export const BACKGROUND_COLORS = ['macaron', 'off-white', 'blue', 'green'] as const

export const TEXT_LAYOUTS = ['standard', 'spaced', 'short-lines'] as const
export interface Settings {
  readingLayout?: typeof TEXT_LAYOUTS[number]
  fontSize: number // 16-24
  bgColor: (typeof BACKGROUND_COLORS)[number]
  ttsSpeed: number // 0.8-1.2
  voiceInputEnabled: boolean
  ttsEnabled: boolean
  /** TTS 引擎：cosyvoice 高品质（硅基流动）| system 系统语音（离线） */
  ttsEngine: 'cosyvoice' | 'system'
  /** CosyVoice 音色（8 个官方预置） */
  ttsVoice: VoiceName
  characterMotionEnabled: boolean
  /** 语音识别语言：'auto' 多语言（粤语/中英夹杂）| 'en' 纯英文 */
  asrLanguage: 'auto' | 'en'
}

export type TTSVoiceSetting = Settings['ttsVoice']

export interface GoalLogEntry {
  sessionId: string
  date: string
  goalType: TaskType
  goalText: string
  completed: boolean
}

/* ---------- 键与默认值 ---------- */

const K = {
  student: 'lexiguide.student',
  sessions: 'lexiguide.sessions',
  messages: 'lexiguide.messages',
  reflections: 'lexiguide.reflections',
  settings: 'lexiguide.settings',
  goalLog: 'lexiguide.goals',
} as const

export const DEFAULT_SETTINGS: Settings = {
  readingLayout: 'standard',
  fontSize: 18,
  bgColor: 'macaron',
  ttsSpeed: 1.0,
  voiceInputEnabled: true,
  ttsEnabled: true,
  ttsEngine: 'cosyvoice',
  ttsVoice: 'anna',
  characterMotionEnabled: false,
  asrLanguage: 'auto',
}

/* ---------- 通用读写 ---------- */

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function write<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    /* 存储不可用时静默降级（内存态继续工作） */
  }
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

/* ---------- Student ---------- */

export function loadStudent(): Student | null {
  return read<Student | null>(K.student, null)
}

export function saveStudent(name: string, grade: string, previous?: Student | null): Student {
  if (previous !== undefined && (loadStudent()?.studentId ?? null) !== (previous?.studentId ?? null)) {
    throw new Error('The profile changed in another tab. Reload before saving.')
  }
  const s: Student = {
    studentId: previous?.studentId ?? uid('stu'),
    name,
    grade,
    createdAt: previous?.createdAt ?? new Date().toISOString(),
  }
  localStorage.setItem(K.student, JSON.stringify(s))
  return s
}

/* ---------- Settings ---------- */

export function loadSettings(): Settings {
  const settings = { ...DEFAULT_SETTINGS, ...read<Partial<Settings>>(K.settings, {}) }
  return {
    ...settings,
    // 旧版默认值 offwhite 和已移除的 cream 都回退到当前默认主题。
    readingLayout: TEXT_LAYOUTS.find(layout => layout === settings.readingLayout) ?? 'standard',
    bgColor: BACKGROUND_COLORS.find((color) => color === settings.bgColor) ?? DEFAULT_SETTINGS.bgColor,
    ttsVoice: isVoiceName(settings.ttsVoice) ? settings.ttsVoice : DEFAULT_SETTINGS.ttsVoice,
    characterMotionEnabled: settings.characterMotionEnabled === true,
  }
}

export function saveSettings(s: Settings): void {
  write(K.settings, s)
}

/* ---------- Sessions ---------- */

export function loadSessions(studentId: string): SessionRecord[] {
  return read<SessionRecord[]>(K.sessions, []).filter(
    (s) => s.studentId === studentId
  )
}

export function saveSession(s: SessionRecord): void {
  const all = read<SessionRecord[]>(K.sessions, [])
  all.push(s)
  write(K.sessions, all)
}

export function updateSession(s: SessionRecord): void {
  const all = read<SessionRecord[]>(K.sessions, [])
  const i = all.findIndex((x) => x.sessionId === s.sessionId)
  if (i >= 0) all[i] = s
  else all.push(s)
  write(K.sessions, all)
}

/* ---------- Messages ---------- */

export function loadMessages(sessionId: string): MessageRecord[] {
  return read<MessageRecord[]>(K.messages, []).filter(
    (m) => m.sessionId === sessionId
  )
}

export function appendMessage(m: Omit<MessageRecord, 'messageId' | 'timestamp'>): MessageRecord {
  const full: MessageRecord = {
    ...m,
    messageId: uid('msg'),
    timestamp: new Date().toISOString(),
  }
  const all = read<MessageRecord[]>(K.messages, [])
  all.push(full)
  write(K.messages, all)
  return full
}

/* ---------- Reflections ---------- */

export function loadReflections(sessionId: string): ReflectionRecord[] {
  return read<ReflectionRecord[]>(K.reflections, []).filter(
    (r) => r.sessionId === sessionId
  )
}

export function appendReflection(
  sessionId: string,
  question: string,
  response: string
): ReflectionRecord {
  const full: ReflectionRecord = {
    reflectionId: uid('ref'),
    sessionId,
    question,
    response,
  }
  const all = read<ReflectionRecord[]>(K.reflections, [])
  all.push(full)
  write(K.reflections, all)
  return full
}

/* ---------- Goal Log（仪表盘目标列表） ---------- */

export function loadGoalLog(studentId: string): GoalLogEntry[] {
  const sessions = loadSessions(studentId)
  return sessions.map((s) => ({
    sessionId: s.sessionId,
    date: s.date,
    goalType: s.goalType,
    goalText: s.goalText,
    completed: s.completed,
  }))
}

/* ---------- Dashboard 聚合 ---------- */

export interface DashboardStats {
  sessionsCompleted: number
  streakDays: number
  confidenceTrend: Array<{ session: number; value: number }>
  skillCounts: Record<TaskType, number>
  recentReflections: Array<{ question: string; response: string }>
}

export function computeDashboard(studentId: string): DashboardStats {
  const sessions = loadSessions(studentId).sort((a, b) =>
    a.date.localeCompare(b.date)
  )
  const completed = sessions.filter((s) => s.completed)

  // streak：按天计连续
  const days = new Set(completed.map((s) => s.date.slice(0, 10)))
  let streak = 0
  const today = new Date()
  for (let i = 0; i < 365; i++) {
    const d = today.toISOString().slice(0, 10)
    if (days.has(d)) {
      streak++
    } else if (i > 0) {
      break
    }
    today.setDate(today.getDate() - 1)
  }

  const confidenceTrend = completed
    .filter((s) => s.confidenceAfter > 0)
    .map((s, i) => ({ session: i + 1, value: s.confidenceAfter }))

  const skillCounts: Record<TaskType, number> = {
    reading: 0,
    writing: 0,
    vocabulary: 0,
    speaking: 0,
  }
  for (const s of completed) skillCounts[s.goalType] += 1

  const recentReflections: DashboardStats['recentReflections'] = []
  for (const s of [...completed].reverse().slice(0, 3)) {
    for (const r of loadReflections(s.sessionId)) {
      if (recentReflections.length < 5) {
        recentReflections.push({ question: r.question, response: r.response })
      }
    }
  }

  return {
    sessionsCompleted: completed.length,
    streakDays: streak,
    confidenceTrend,
    skillCounts,
    recentReflections,
  }
}

export { REFLECTION_QUESTIONS }
