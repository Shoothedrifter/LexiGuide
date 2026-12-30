import { useEffect } from 'react'
import { TASKS, type TaskType } from '../../../shared/tasks'
import { ProfileForm } from './ProfileForm'
import { GoalDetailScreen } from '../GoalSetter/GoalScreens'
import { ConfidenceScreen } from '../Reflection/ConfidenceScreen'
import { backTo, navigate } from '../../lib/student-navigation'
import type { Student } from '../../lib/store'

const activitiesByTab = { write: 'writing', words: 'vocabulary', speak: 'speaking' } as const
export type ActivityTab = keyof typeof activitiesByTab
export function goalDraftKey(id: string, type: TaskType) {
  return 'lexiguide.goal.' + id + '.' + TASKS[type][0].id
}

interface Props {
  tab: ActivityTab
  confidence: boolean
  student: Student | null
  busy: boolean
  ensureStudent: (name: string, grade: string) => Student
  onBegin: (type: TaskType, goal: string, rating: number) => void
}

export function ActivitySetup({ tab, confidence, student, busy, ensureStudent, onBegin }: Props) {
  const type = activitiesByTab[tab]
  const goalPath = '#' + tab + '/goal'
  const parent = tab === 'speak' ? '#activities' : '#' + tab
  const key = student ? goalDraftKey(student.studentId, type) : ''
  const draft = key ? sessionStorage.getItem(key) ?? '' : ''
  useEffect(() => {
    if (confidence && !draft.trim()) navigate(goalPath, true)
  }, [confidence, draft, goalPath])
  if (!student) return <ProfileForm student={null} busy={busy} nextTask={TASKS[type][0].title}
    onBack={() => backTo(parent)} onSave={ensureStudent} />
  if (confidence && draft.trim()) return <ConfidenceScreen busy={busy} title="How do you feel about this goal?"
    subtitle="Pick the face that shows how sure you feel right now."
    onBack={() => history.state?.studentFrom === goalPath ? history.back() : navigate(goalPath, true)}
    onSubmit={n => onBegin(type, draft.trim(), n)} />
  return <GoalDetailScreen key={key} taskType={type} taskTitle={TASKS[type][0].title} initialText={draft}
    onDraftChange={value => sessionStorage.setItem(key, value)}
    onBack={() => backTo(parent)} onConfirm={goal => {
      sessionStorage.setItem(key, goal)
      navigate('#' + tab + '/confidence')
    }} />
}
