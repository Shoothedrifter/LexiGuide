import type { LearningTask } from '../../shared/tasks.ts'
import type { TutorInput } from './context.ts'
import { tutorTurn } from './context.ts'

type ReadingAnswerReason = 'reading-answer-disclosed' | 'reading-answer-overhint'

interface ReadingAnswer {
  asks: (question: string, turn: string) => boolean
  studentAnswer: RegExp
  disclosure?: RegExp
  directAssertion?: RegExp
  revealingHint?: (reply: string, previous: string) => boolean
}

const feelingQuestion = /\b(?:how\b[^?]{0,45}\bfeel(?:s|ing)?|what (?:(?:did|does) (?:leo|he) feel|(?:is|was) (?:leo|he) feeling)|(?:what|which) (?:feeling|emotion)|(?:what|which) (?:word|words|phrase|line|detail)\b[^?]{0,65}\b(?:feel(?:s|ing)?|felt|emotion|worry))\b/i
const ending = /\b(?:(?:feel(?:s|ing)?|have) now|at the end|by the end|afterward|finally|anymore|new feeling)\b/i
const secondLine = /\b(?:(?:second|2nd) (?:line|sentence)|(?:line|sentence) (?:two|2))\b/i
const initialLetter = /\b(?:(?:starts|begins) with|first letter is) ["']?l\b/i

const finalLine = /\b(?:the (?:very )?(?:final|last|closing) (?:line|sentence|paragraph)|(?:at|in) the ending)\b/i
const feelingChange = /\b(?:what (?:changed|is different now)|how\b[^?]{0,45}\bfeelings? (?:change|changed))\b/i
const evidenceQuestion = /\b(?:what|which) (?:word|words|phrase|line|detail)\b/i
const storySubject = '(?:leo|he|the boy)'
const moodVerb = '(?:is|was|feels?|felt)'
const fear = '(?:afraid|scared|frightened|fearful)'
const noFear = `(?:not(?: at all)?|no longer)(?: feeling)? ${fear}`
const negatedFeelingVerb = "(?:isn't|wasn't|(?:does|did)(?:n't| not) feel)"
const noFearStatement = `${storySubject}(?:(?: ${moodVerb}|'s) ${noFear}| ${negatedFeelingVerb} (?:feeling )?${fear})`
const noFearOption = `(?:is|was) ${storySubject} ${noFear}`
const statedNoFear = `(?:${noFearStatement}|${noFearOption})`
const reducedFear = `(?:less ${fear}|calmer|more confident)`
const reducedFearStatement = `(?:${storySubject}(?: ${moodVerb}|'s)|(?:is|was) ${storySubject}) ${reducedFear}`
const studentPreface = '(?:(?:i think(?: that)?|maybe|at the end|by the end|in the end)[, ]+)?'
const startOfStory = String.raw`(?!.*\b(?:at first|initially|at the (?:start|beginning)|before (?:he moved|the move|moving))\b)`
const studentNoFear = new RegExp(String.raw`^${startOfStory}${studentPreface}(?:${noFearStatement}|${noFear})\b`, 'i')
const studentReducedFear = new RegExp(
  String.raw`^${startOfStory}${studentPreface}(?:${noFearStatement}|${noFear}|${reducedFearStatement}|${reducedFear})\b`,
  'i',
)
const disclosedNoFear = new RegExp(String.raw`\b${statedNoFear}\b|["']${noFear}["']|^${noFear}(?=[.!?]|$)`, 'i')
const disclosedEnding = new RegExp(
  String.raw`\b${statedNoFear} (?:anymore|any more|now)\b|\b${storySubject}(?: ${moodVerb}|'s) no longer (?:feeling )?${fear}\b`,
  'i',
)
const hintedReducedFear = new RegExp(String.raw`\b${reducedFearStatement}\b`, 'i')

function asksEndingEmotion(question: string, turn: string): boolean {
  return feelingChange.test(question) || ending.test(question)
    || (finalLine.test(turn) && (feelingQuestion.test(question) || evidenceQuestion.test(question)))
    || (evidenceQuestion.test(question) && disclosedNoFear.test(question))
}

const openingActionLocation = /\b(?:(?:first|opening) (?:line|sentence)|(?:line|sentence) (?:one|1)|last month)\b/i
const openingActionQuestion = /\bwhat (?:did (?:leo|he) do|happened)\b/i
const openingChangeQuestion = /\bwhat (?:(?:big|main|major) )?change happened (?:in (?:his|leo's) life|to (?:leo|him))\b/i

// Each entry names a teachable fact and the questions for which it is an answer.
const readingAnswers: Readonly<Partial<Record<string, readonly ReadingAnswer[]>>> = {
  'reading-01': [
    {
      asks: question => feelingQuestion.test(question) && !ending.test(question),
      studentAnswer: /^(?:(?:i think(?: that)?|maybe|at first)[, ]+)?(?:(?:leo|he)(?: (?:felt|feels?|was|is)|'s) (?:feeling )?(?:very |really )?lost\b|lost(?:$|,| (?:at first|because|in (?:a|the) new city)\b))/i,
      disclosure: /["']lost["']|\b(?:look at(?: the word)?|read(?: the word)?|think about(?: the word)?|(?:the )?(?:word|answer|feeling) (?:is|was)|what does) ["']?lost\b|^lost[.!]/i,
      directAssertion: /\b(?:(?:leo|he|the boy)(?: (?:felt|feels?|was|is|seemed|seems)|'s) (?:feeling )?(?:very |really |a bit )?(?:lost|confused|worried)|lost (?:is|was) how (?:leo|he) (?:felt|feels)|(?:was|is|did) (?:leo|he) (?:feeling |feel )?lost)\b/i,
      revealingHint: (reply, previous) => /\b(?:leo|the boy)'s worry\b/i.test(reply)
        || (initialLetter.test(reply) && (secondLine.test(reply) || secondLine.test(previous))),
    },
    {
      asks: asksEndingEmotion,
      studentAnswer: studentNoFear,
      disclosure: disclosedNoFear,
      directAssertion: disclosedEnding,
    },
    {
      asks: asksEndingEmotion,
      studentAnswer: studentReducedFear,
      revealingHint: reply => hintedReducedFear.test(reply),
    },
    {
      asks: question => /\b(?:main idea|mainly about|story (?:is )?about|what changed|what is different at the end|how (?:does|did) (?:he|leo) change|what is (?:leo's|his) (?:new )?routine)\b/i.test(question),
      studentAnswer: /^(?:(?:i think|maybe)[, ]+)?(?:leo|he)\b[^?]{0,42}\b(?:found a new routine|made friends|found a way to connect|goes to the park every day)\b/i,
      disclosure: /\b(?:find(?:s|ing)?|found|build(?:s|ing)?|built) (?:himself )?a new routine\b|\b(?:leo|he) (?:makes? friends|made friends|finds? a way to connect|found a way to connect|goes to the park every day)\b/i,
    },
    {
      asks: question => /\b(?:what|which action)\b[^?]{0,55}\b(?:on|at) the bench\b/i.test(question),
      studentAnswer: /^(?:(?:i think|maybe)[, ]+)?(?:(?:leo|he) (?:was )?)?watch(?:ed|ing) (?:the )?birds\b/i,
      disclosure: /\bwatch(?:ed|es|ing)? (?:the )?birds\b/i,
    },
    {
      asks: (question, turn) => openingChangeQuestion.test(question)
        || (openingActionLocation.test(turn) && openingActionQuestion.test(question)),
      studentAnswer: /^(?:(?:i think(?: that)?|maybe)[, ]+)?(?:(?:leo|he) )?(?:moved|relocated|changed (?:his )?homes?|went to live)\b/i,
      disclosure: /\b(?:leo|he|the boy) (?:moved|relocated|changed (?:his )?homes?|went to live)\b|\b(?:(?:leo|the boy)'s|his) (?:move|relocation)\b|\b(?:moved|moving|relocated|relocating) to (?:a|the) new city\b/i,
    },
    {
      asks: question => /\bwhere did (?:leo|he) (?:move|relocate|go to live)\b/i.test(question),
      studentAnswer: /^(?:(?:i think(?: that)?|maybe)[, ]+)?(?:(?:leo|he) (?:moved to|relocated to|went to live in) )?(?:a |the )?new city\b/i,
      disclosure: /\b(?:a|the) new city\b/i,
    },
    {
      asks: question => /\b(?:what is the title|(?:what|which) words (?:are in|do you see in) (?:the title|["']a new city["']))/i.test(question),
      studentAnswer: /^(?:(?:i think|maybe|the title is)[, ]+)?["']?a new city\b/i,
      disclosure: /\ba new city\b/i,
    },
  ],
}

function normalize(text: string): string {
  return text.normalize('NFKC').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim()
}

function questionIn(text: string): string {
  return text.match(/[^.!?]+\?/)?.[0].trim() ?? ''
}

/** Check the known facts of a built-in reading task before its draft reaches the judge. */
export function detectReadingAnswerLeak(input: TutorInput, task: LearningTask, candidate: string): ReadingAnswerReason | null {
  const answers = task.type === 'reading' && !input.material ? readingAnswers[task.id] : undefined
  if (!answers) return null

  const reply = normalize(candidate)
  const context = tutorTurn(input)
  const previous = normalize(context.previousQuestion ?? '')
  const previousQuestion = questionIn(previous)
  const currentQuestion = questionIn(reply)
  const student = input.mode === 'followup' ? normalize(context.student ?? '') : ''
  const statement = student.match(/^[^.!?]+(?=[.!]|$)/)?.[0] ?? ''

  for (const answer of answers) {
    if (answer.studentAnswer.test(statement)) continue
    const asked = answer.asks(previousQuestion, previous) || answer.asks(currentQuestion, reply)
    if (answer.directAssertion?.test(reply) || (asked && answer.disclosure?.test(reply))) return 'reading-answer-disclosed'
    if (asked && answer.revealingHint?.(reply, previous)) return 'reading-answer-overhint'
  }
  return null
}
