import type { TutorInput } from './context.ts'
import type { LearningTask } from '../../shared/tasks.ts'
import type { ModelMessage } from '../model/client.ts'
export function repairMessages(prompt: string, input: TutorInput, task: LearningTask, draft: string, reasons: string[], previous: string | undefined): ModelMessage[] {
  return [
    { role: 'system', content: prompt },
    { role: 'user', content: JSON.stringify({ task, goal: input.state.goal, mode: input.mode, student: input.studentText, previousQuestion: previous, rejectedDraft: draft, violations: reasons }) },
  ]
}
