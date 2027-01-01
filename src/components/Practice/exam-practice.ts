import type { Lang } from '../EvidenceReading/reading-api'

export type Translate = (en: string, zh: string) => string
export const translate = (lang: Lang): Translate => (en, zh) => lang === 'en' ? en : zh
export const drills = ['grammar', 'inference', 'editing', 'listening', 'speaking'] as const
export type Drill = typeof drills[number]
export type Paper = Drill | 'reading' | 'writing' | 'both'
export type Sheet = {
  id: string; mode: 'paper' | 'drill' | 'mock'; paper: Paper; version: number; startedMs: number
  allowedTools: ('listen' | 'chinese')[]; minutes: number; deadlineMs: number | null
  status: 'active' | 'expired' | 'submitted'
}
export type Attempt = Sheet & {
  nowMs: number; answers: string[]
  questions: { kind: 'choice' | 'writing' | 'speaking'; prompt: string; passage?: string; choices?: string[] }[]
  results?: { outcome: 'correct' | 'retry' | 'self-review' | 'unanswered'; feedback: string }[]
}
export type Exam = {
  id: string; version: number; title: string; date: string; latest: string
  classId: string | null; showBefore: number; topics: Drill[]
}
export type Scheduled = Exam & {
  conflict: boolean; editable: boolean; completed: Drill[]; unscheduled: Drill[]
  steps: { date: string; minutes: number; topic: Drill }[]
}
export type Calendar = {
  today: string; latest: string; exams: Scheduled[]; managed: Exam[]; attempts: Sheet[]
  classes: string[]; budget?: number; availableToday?: number
}
export const titles = (t: Translate) => ({
  grammar: t('Story grammar', '故事語法'), inference: t('Inference', '推斷'),
  editing: t('Paragraph editing', '段落修改'), listening: t('Listening in parts', '分段聽辨'),
  speaking: t('Short talk', '短口述'), reading: t('Reading', '閱讀'), writing: t('Writing', '寫作'),
  both: t('Mini mock', '迷你模擬試'),
})
export const attemptsPath = '/attempts/'
export type Call = <T>(path: string, data?: object) => Promise<T>
export type Run = (operation: (call: Call) => Promise<void>, background?: boolean) => void
