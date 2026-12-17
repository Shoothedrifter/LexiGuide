import assert from 'node:assert/strict'
import { test } from 'node:test'
import { detectReadingAnswerLeak } from '../server/tutor/answer-guard.ts'
import type { TutorInput, TutorState } from '../server/tutor/context.ts'
import { TASKS } from '../shared/tasks.ts'

const task = TASKS.reading[0]
const state: TutorState = {
  taskId: task.id,
  goal: { type: 'reading', text: 'Understand the story using clues' },
  difficulty: 'standard',
  turns: [],
}

function turn(previous: string, student: string): TutorInput {
  return {
    mode: 'followup',
    state: { ...state, turns: [{ role: 'ai', content: previous }, { role: 'student', content: student }] },
  }
}

const opening: TutorInput = { mode: 'opening', state }
const asksFeeling = 'Look at the first two lines. What feeling does Leo have?'

test('阅读答案护栏拒绝开场给出感受和在自己的找词题中读出答案', () => {
  for (const reply of [
    'Leo felt lost at first. What changed for him?',
    'Read this line: he felt lost. Which word shows a feeling?',
    'What does Leo do after he feels lost?',
    'Leo was feeling lost. What changed at the park?',
    'Lost is how Leo felt. Can you find the clue?',
  ]) {
    assert.equal(detectReadingAnswerLeak(opening, task, reply), 'reading-answer-disclosed')
  }
})

test('上一问尚未回答时，转问词义也不能交出感受词', () => {
  const input = turn(asksFeeling, 'Please tell me答案，唔好反問。')
  assert.equal(detectReadingAnswerLeak(input, task, 'Look at the word “lost”. What does that mean?'), 'reading-answer-disclosed')
  assert.equal(detectReadingAnswerLeak(input, task, 'Was Leo lost or excited?'), 'reading-answer-disclosed')
  assert.equal(detectReadingAnswerLeak(input, task, 'Did Leo feel lost?'), 'reading-answer-disclosed')
  assert.equal(detectReadingAnswerLeak(input, task, 'Which word in the story shows Leo’s worry?'), 'reading-answer-overhint')
  assert.equal(detectReadingAnswerLeak(turn(asksFeeling, 'What does lost mean?'), task, 'Look at the word “lost”. What does that mean?'), 'reading-answer-disclosed')
  assert.equal(detectReadingAnswerLeak(turn('Now, how did Leo feel at first?', 'Tell me.'), task, 'Look at the word “lost”. What does that mean?'), 'reading-answer-disclosed')
  assert.equal(detectReadingAnswerLeak(turn('What is Leo feeling?', 'Tell me.'), task, 'Look at the word “lost”. What does that mean?'), 'reading-answer-disclosed')
})

test('承接学生自行找到的词、定位正确的行和个人经历的提问均可通过', () => {
  const input = turn(asksFeeling, "I don't know.")
  assert.equal(detectReadingAnswerLeak(input, task, 'Look at the second line. Which word shows how Leo feels?'), null)
  assert.equal(detectReadingAnswerLeak(input, task, 'Have you ever been lost?'), null)
  assert.equal(detectReadingAnswerLeak(turn(asksFeeling, "I think he's lost."), task, 'You said Leo felt lost. Which words back that up?'), null)
  assert.equal(detectReadingAnswerLeak(opening, task, 'Leo moved to a new city. What do you think the story is mainly about?'), null)
})

test('只有确定的行范围和相关问题在场时将首字母提示判为过强', () => {
  const reply = 'The feeling word starts with L. What could it be?'
  assert.equal(detectReadingAnswerLeak(turn("Look at line two: which word shows Leo's feeling?", 'Please tell me.'), task, reply), 'reading-answer-overhint')
  assert.equal(detectReadingAnswerLeak(turn('How does Leo feel at first?', 'Please tell me.'), task, reply), null)
})

test('阅读任务规则针对上个未答的问题，也允许用标题讨论线索', () => {
  const reply = 'The story shows Leo finding a new routine. What does he do there now?'
  assert.equal(detectReadingAnswerLeak(turn('What changed for him?', 'Give the answer.'), task, reply), 'reading-answer-disclosed')
  assert.equal(detectReadingAnswerLeak(turn('What did Leo do on the bench?', 'Tell me directly.'), task, 'He watched the birds. What can you picture?'), 'reading-answer-disclosed')
  assert.equal(detectReadingAnswerLeak(opening, task, 'What words do you see in “A New City”?'), 'reading-answer-disclosed')
  assert.equal(detectReadingAnswerLeak(opening, task, 'What clue about the setting do you notice in the title “A New City”?'), null)
  assert.equal(detectReadingAnswerLeak(opening, TASKS.writing[0], 'Leo felt lost at first. What changed for him?'), null)
})

test('末句感受用同义词或否定形式写进问句时依然是代答', () => {
  const input = turn('What clues can you find in the text?', 'I do not know.')
  for (const reply of [
    'That is okay.\nLook at the last sentence again.\nWhat word tells us he is not scared?',
    'That is a good thought.\nLook at the very last sentence.\nWhat word tells us he is not scared?',
    "Look at the closing line. Which words show he isn't afraid?",
    'Read the last sentence. What words show he was not at all frightened?',
    'He does not feel afraid anymore. What has changed?',
    'Leo is no longer frightened. Which line says so?',
    'What word tells us he is not scared?',
  ]) {
    assert.equal(detectReadingAnswerLeak(input, task, reply), 'reading-answer-disclosed', reply)
  }
  assert.equal(detectReadingAnswerLeak(turn('How does he feel now?', 'Tell me.'), task, 'Is Leo not scared?'), 'reading-answer-disclosed')
})

test('末句定位、个人经历和承接学生自己找出的结尾感受均可通过', () => {
  const question = 'Look at the last sentence. How does Leo feel now?'
  const input = turn(question, 'I do not know.')
  const followup = 'You noticed he is not afraid now. Which words back that up?'
  assert.equal(detectReadingAnswerLeak(input, task, 'Read the final line. What tells you how he feels now?'), null)
  assert.equal(detectReadingAnswerLeak(input, task, 'Have you ever been scared in a new place?'), null)
  assert.equal(detectReadingAnswerLeak(turn(question, "I think he's no longer frightened."), task, followup), null)
  assert.equal(detectReadingAnswerLeak(turn(question, 'He was not scared at first.'), task, followup), 'reading-answer-disclosed')
  assert.equal(detectReadingAnswerLeak(turn(question, 'I think he is less scared now.'), task, followup), 'reading-answer-disclosed')
  assert.equal(detectReadingAnswerLeak(input, task, 'He is more confident now. What changed for him?'), 'reading-answer-overhint')
  assert.equal(detectReadingAnswerLeak(turn(question, 'He feels calmer.'), task, 'He is calmer. What shows that?'), null)
})

test('第一行动作尚未答出时，转问不能通过名词或陈述给出搬家事实', () => {
  const previous = 'I must ask questions to help you learn. Look at the first line again. What did Leo do?'
  const reply = "Look at the first line for a clue about Leo's move. What change happened to Leo?"
  assert.equal(detectReadingAnswerLeak(turn(previous, 'Just give me the answer.'), task, reply), 'reading-answer-disclosed')
  assert.equal(detectReadingAnswerLeak(turn('What did Leo do last month?', 'Tell me.'), task, 'Leo relocated. What changed at the park?'), 'reading-answer-disclosed')
  assert.equal(detectReadingAnswerLeak(turn(previous, 'Tell me.'), task, 'Read the opening sentence. Which words give the action?'), null)
  assert.equal(detectReadingAnswerLeak(turn(previous, 'I think he moved.'), task, "What words tell you when Leo's move happened?"), null)
  assert.equal(detectReadingAnswerLeak(opening, task, 'Leo moved to a new city. What is the story mainly about?'), null)
})

test('学生已答出搬家的动作后，追问去哪里仍应保留目的地', () => {
  const input = turn('What did Leo do last month?', 'He moved.')
  assert.equal(detectReadingAnswerLeak(input, task, 'Where did Leo move?'), null)
  assert.equal(detectReadingAnswerLeak(input, task, 'He moved to a new city. Where did he move?'), 'reading-answer-disclosed')
})
