import type { MaterialEvidence } from '../../shared/contracts.ts'
import type { TutorInput } from './context.ts'
import { assertsSourcePosition, isWorksheetInstruction, repeatsWorksheetInstruction } from './material.ts'
import { validateMessage } from './validate.ts'

type MaterialTurn = TutorInput & { material: MaterialEvidence }

export interface MaterialQuestion {
  id: string
  text: string
}

const negation = /\b(?:no|not|never|none|cannot|except|unless|without|[a-z]+n['’]t)\b/i
const mayHaveMissedRule = /\b(?:skip|omit|miss out|leave\b[^.!?]{0,40}\bblank|(?:don't|do not) (?:need|have) to)\b|留空|跳[过過]|漏[答做]|[无無]需|不[用必]/i
const taskReference = /\b(?:question|exercise|item)\s+\d+\b/i
const timeCue = /\b(?:before|after|during|while|until|then|later|finally)\b/i
const contrastCue = /\b(?:however|although|instead|unlike|whereas)\b|,\s*but\b/i
const causeCue = /\b(?:because|so that|therefore|as a result|due to)\b/i

function worksheetQuestions(input: MaterialTurn, instruction: string): string[] {
  const latest = input.state.turns.at(-1)
  const student = input.studentText ?? (latest?.role === 'student' ? latest.content : '')
  const action = 'Which word names the action in the instruction?'
  const paraphrase = 'How would you put the instruction in your own words?'
  const rule = 'Which words tell you what your work needs to include?'
  const target = taskReference.test(instruction)
    ? 'Which words point to a part of the worksheet?'
    : rule
  const nearby = 'Look at the words around the action. Which word changes its meaning?'
  if (negation.test(instruction) && (input.mode === 'hint' || mayHaveMissedRule.test(student))) {
    return [
      nearby,
      'Read the whole rule again. Which word is easy to miss?',
      'Which words around the action could change how you read the rule?',
    ]
  }
  if (input.mode === 'opening') return ['What does this instruction ask you to do?', action, target, paraphrase]
  if (input.mode === 'hint') return [action, 'Which part of the instruction gives you a clue?', target, paraphrase]
  return [target, paraphrase, action, rule]
}

function readingQuestions(input: MaterialTurn, passage: string): string[] {
  const clues = [
    ...(timeCue.test(passage) ? ['Which words tell you when an action happened?'] : []),
    ...(contrastCue.test(passage) ? ['Which words show a difference in the passage?'] : []),
    ...(causeCue.test(passage) ? ['Which words help you see why something happened?'] : []),
  ]
  if (input.mode === 'opening') {
    return ['What is this passage mainly about?', ...clues, 'Which detail helps you find the main idea?']
  }
  if (input.mode === 'hint' || input.state.difficulty === 'simpler') {
    const start = passage.split(/[.!?](?=\s|$)|\n/, 1)[0]
    const firstStep = timeCue.test(start)
      ? 'Read the opening sentence again. Which words tell you when the action happened?'
      : 'Read the start again. Which words seem important?'
    return [firstStep, ...clues, 'Which detail gives you a clue?']
  }
  return [
    'Which detail in the passage supports your idea?',
    'What words in the passage helped you reach that idea?',
    'Which detail would you use to explain your idea to a friend?',
  ]
}

/** Source and student text guide the selection of locally written questions. */
export function buildMaterialQuestions(input: MaterialTurn, previous?: string): readonly MaterialQuestion[] {
  const passages = input.material.passages.map(({ text }) => text)
  const instruction = input.material.instruction?.text ?? passages.find(isWorksheetInstruction)
  const questions = instruction
    ? worksheetQuestions(input, instruction)
    : readingQuestions(input, passages.join('\n'))
  const safe = (text: string) => validateMessage(text, previous).ok
    && !assertsSourcePosition(text)
    && !repeatsWorksheetInstruction(text, input.material)
  const approved = [...new Set(questions)].filter(safe)
  const options = approved.length ? approved : ['What stands out?', 'What seems important?'].filter(safe)
  return options.slice(0, 4).map((text, index) => ({ id: String(index + 1), text }))
}
