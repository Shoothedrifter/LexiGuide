import type { TutorInput } from './context.ts'
import type { LearningTask } from '../../shared/tasks.ts'
import type { ModelMessage } from '../model/client.ts'
import type { MaterialEvidence } from '../../shared/contracts.ts'
import { materialData, MATERIAL_PROTOCOL } from './material.ts'
export function repairMessages(prompt: string, input: TutorInput, task: LearningTask, draft: string, reasons: string[], previous: string | undefined): ModelMessage[] {
  return [
    { role: 'system', content: prompt },
    { role: 'user', content: JSON.stringify({ task, goal: input.state.goal, mode: input.mode, student: input.studentText, previousQuestion: previous, rejectedDraft: draft, violations: reasons }) },
  ]
}

export function repairMaterialMessages(
  prompt: string, input: TutorInput & { material: MaterialEvidence }, draft: string, reasons: string[], previous: string | undefined,
): ModelMessage[] {
  return [
    { role: 'system', content: `${prompt}\n${MATERIAL_PROTOCOL}` },
    { role: 'user', content: JSON.stringify({ ...materialData(input), previousQuestion: previous, rejectedDraft: draft, violations: reasons }) },
  ]
}
