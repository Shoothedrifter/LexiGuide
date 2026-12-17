import { tutorTurn, type TutorInput } from './context.ts'
import type { LearningTask } from '../../shared/tasks.ts'
import type { ModelMessage } from '../model/client.ts'
export function repairMessages(prompt: string, input: TutorInput, task: LearningTask, draft: string | undefined, reasons: string[]): ModelMessage[] {
  return [
    { role: 'system', content: prompt },
    { role: 'user', content: JSON.stringify({ task, goal: input.state.goal, mode: input.mode, ...tutorTurn(input), rejectedDraft: draft, violations: reasons }) },
  ]
}
