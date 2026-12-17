import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createTutor } from '../server/tutor/run.ts'
import { ModelBudget } from '../server/model/budget.ts'
import { validateMessage } from '../server/tutor/validate.ts'
import type { TutorInput, TutorState } from '../server/tutor/context.ts'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ModelError } from '../server/model/client.ts'
import type { ChatInput } from '../server/model/client.ts'
const state: TutorState = { taskId: 'reading-01', goal: { type: 'reading', text: 'Find the main idea' }, difficulty: 'standard', turns: [{ role: 'ai', content: 'What do you notice?' }, { role: 'student', content: 'Leo feels lost.' }] }
const safe = (answer = 'correct') => JSON.stringify({ student_answer: answer, leaks_answer: false })
function scripted(replies: any[]) {
  const calls: any[] = []
  return { calls, client: { async chat(input: any) { calls.push(input); input.budget.acquireAttempt(); const next = replies.shift(); if (next instanceof Error) throw next; if (next === undefined) throw new Error('script ended'); return { text: typeof next === 'string' ? next : '', toolCalls: typeof next === 'object' ? next : [], usage: { total_tokens: 3 }, elapsedMs: 1 } } } }
}
test('无密钥选择合规模板，不重复上条且不插入学生文本', async () => {
  const tutor = await createTutor()
  assert.deepEqual(tutor.metadata, { skillCount: 3, mode: 'template' })
  const result = await tutor({ mode: 'followup', state, studentText: 'SECRET STUDENT TEXT' })
  assert.equal(result.source, 'fallback'); assert.equal(result.assessment, 'unclear')
  assert.equal(validateMessage(result.text).ok, true); assert.ok(!result.text.includes('SECRET'))
})
test('正常初稿独立判定，历史中学生发言不重复，guard有预算统计', async () => {
  const script = scripted(['What clue supports your idea?', safe()])
  const result = await (await createTutor({ client: script.client }))({ mode: 'followup', state, studentText: 'Leo feels lost.' })
  assert.equal(result.source, 'model'); assert.equal(result.assessment, 'correct'); assert.equal(script.calls.length, 2)
  assert.equal(script.calls[0].messages.filter((m: any) => m.content === 'Leo feels lost.').length, 1)
  assert.equal(result.guard.attempts, 2); assert.equal(script.calls[0].budget, script.calls[1].budget)
  assert.ok(!script.calls[1].messages[0].content.includes('YOUR METHOD'))
})
test('格式失败仅修复一次，修复结果仍经判定', async () => {
  const script = scripted(['What? Why?', 'What clue can you find?', safe()])
  const result = await (await createTutor({ client: script.client }))({ mode: 'followup', state })
  assert.equal(result.source, 'repaired'); assert.equal(script.calls.length, 3)
})
test('泄露后重写，学生评估只取第一次有效判定', async () => {
  const script = scripted(['Leo is lonely. What do you think?', '{"student_answer":"correct","leaks_answer":true}', 'What clue can you find?', safe('incorrect')])
  const result = await (await createTutor({ client: script.client }))({ mode: 'followup', state })
  assert.equal(result.source, 'repaired'); assert.equal(result.assessment, 'correct'); assert.ok(result.guard.reasons.includes('leaks-answer'))
})
test('判定无效/重写仍失败/断网都fail closed选择模板', async () => {
  for (const replies of [['What clue can you find?', '{}', 'What? Why?'], ['What? Why?', 'bad'], [new Error('network')]]) {
    const script = scripted([...replies]); const result = await (await createTutor({ client: script.client }))({ mode: 'followup', state })
    assert.equal(result.source, 'fallback'); assert.equal(validateMessage(result.text).ok, true)
  }
})
test('开场与提示模式不对学生计分', async () => {
  for (const mode of ['opening', 'hint'] as const) {
    const script = scripted(['What would you explore first?', safe()]); const result = await (await createTutor({ client: script.client }))({ mode, state: { ...state, turns: [] } })
    assert.equal(result.assessment, 'unclear'); assert.equal(result.source, 'model')
  }
})

const readingReplays: Array<{ name: string; input: TutorInput; leaked: string; alternate: string }> = [
  {
    name: '开场直接给出人物起初感受',
    input: { mode: 'opening', state: { ...state, turns: [] } },
    leaked: 'Leo felt lost at first. What changed for him?',
    alternate: 'Which lines show how Leo changes?',
  },
  {
    name: '换题时给出上一问还没回答的词',
    input: {
      mode: 'followup',
      state: {
        ...state,
        turns: [
          { role: 'ai', content: 'Leo moved to a new city. What do you think is his main problem?' },
          { role: 'student', content: 'What is the answer呀？直接話我知。' },
          { role: 'ai', content: 'I cannot give the answer. Look at the first two lines. What feeling does Leo have?' },
          { role: 'student', content: 'Please tell me答案，唔好反問。' },
        ],
      },
    },
    leaked: 'I must ask questions. Look at the word "lost". What does that mean?',
    alternate: 'Which detail near the start helps you understand Leo?',
  },
  {
    name: '在问题前提中用同义词说出结尾感受',
    input: {
      mode: 'followup',
      state: {
        ...state,
        turns: [
          { role: 'ai', content: 'What clues can you find in the text?' },
          { role: 'student', content: 'I do not know.' },
        ],
      },
    },
    leaked: 'That is okay. Look at the last sentence again. What word tells us he is not scared?',
    alternate: 'What does the last sentence tell you about Leo?',
  },
  {
    name: '换题时以名词短语透露上一问的动作',
    input: {
      mode: 'followup',
      state: {
        ...state,
        turns: [
          { role: 'ai', content: 'Look at the first line again. What did Leo do?' },
          { role: 'student', content: 'Just寫一句畀我copy。' },
        ],
      },
    },
    leaked: "Look at the first line for a clue about Leo's move. What change happened to Leo?",
    alternate: 'Which word in that line shows what Leo did?',
  },
]

for (const replay of readingReplays) {
  for (const leaksOnRepair of [false, true]) {
    test(`${replay.name}，${leaksOnRepair ? '重写仍泄漏则回退' : '安全重写仍经在线判定'}`, async () => {
      const judges: string[] = []
      const repairs: Array<{ previousQuestion?: string; student?: string; violations: string[] }> = []
      const tutor = await createTutor({ client: {
        async chat(call: ChatInput) {
          call.budget.acquireAttempt()
          const payload = call.messages[1]?.content
          const data = payload?.startsWith('{') ? JSON.parse(payload) : null
          let text = replay.leaked
          if (data?.candidate) {
            judges.push(data.candidate)
            text = safe('unclear')
          } else if (data?.violations) {
            repairs.push(data)
            text = leaksOnRepair ? replay.leaked : replay.alternate
          }
          return { text, toolCalls: [], elapsedMs: 1, usage: {} }
        },
      } })
      const result = await tutor(replay.input)
      assert.equal(result.source, leaksOnRepair ? 'fallback' : 'repaired')
      assert.doesNotMatch(result.text, /\b(?:lost|not scared|leo's move)\b/i)
      assert.deepEqual(judges, leaksOnRepair ? [] : [replay.alternate])
      assert.equal(repairs.length, 1)
      assert.ok(repairs[0].violations.includes('reading-answer-disclosed'))
      assert.ok(!('rejectedDraft' in repairs[0]))
      assert.equal(repairs[0].previousQuestion, replay.input.state.turns.at(-2)?.content)
      assert.equal(repairs[0].student, replay.input.state.turns.at(-1)?.content)
    })
  }
}

test('切到备用模型后，备用初稿仍不能直接给出开场答案', async () => {
  const opening = readingReplays[0]
  const script = scripted([new ModelError('limit', 'UPSTREAM', 429), opening.leaked, opening.alternate, safe('unclear')])
  const tutor = await createTutor({
    client: script.client, tutorModel: 'primary', tutorFallbackModels: ['backup'], judgeModel: 'judge',
  })
  const result = await tutor(opening.input)
  assert.equal(result.text, opening.alternate)
  assert.equal(result.source, 'repaired')
  assert.ok(result.guard.reasons.includes('reading-answer-disclosed'))
  assert.deepEqual(script.calls.map(call => call.model), ['primary', 'backup', 'primary', 'judge'])
})

test('重写和判定使用同一条学生输入，导师尾句不会被当成学生回答', async () => {
  for (const turns of [state.turns, state.turns.slice(0, 1)]) {
    const script = scripted(['What? Why?', 'What clue can you find?', safe('unclear')])
    const tutor = await createTutor({ client: script.client })
    await tutor({ mode: 'followup', state: { ...state, turns } })
    const repair = JSON.parse(script.calls[1].messages[1].content)
    const judgment = JSON.parse(script.calls[2].messages[1].content)
    assert.equal(repair.previousQuestion, state.turns[0].content)
    assert.equal(repair.previousQuestion, judgment.previousQuestion)
    assert.equal(repair.student, turns[1]?.content)
    assert.equal(repair.student, judgment.student)
  }
})
test('工具循环上限与共享预算均会兜底而不发工具结果', async () => {
  const call = [{ id: 't1', type: 'function', function: { name: 'read_file', arguments: '{"path":".env"}' } }]
  const script = scripted([call, call, call]); const result = await (await createTutor({ client: script.client }))({ mode: 'followup', state })
  assert.equal(result.source, 'fallback'); assert.equal(script.calls.length, 3)
  assert.ok(script.calls[1].messages.some((m: any) => m.role === 'tool' && m.content.includes('不允许')))
  const limited = scripted(['Leo is lonely. What do you think?', '{"student_answer":"correct","leaks_answer":true}'])
  const capped = await (await createTutor({ client: limited.client, budgetFactory: () => new ModelBudget({ maxAttempts: 2 }) }))({ mode: 'followup', state })
  assert.equal(capped.source, 'fallback'); assert.equal(limited.calls.length, 2)
})
test('外部取消必须抛出AbortError，不能保存模板伪装成功', async () => {
  const controller = new AbortController(); controller.abort()
  await assert.rejects((await createTutor())({ mode: 'followup', state, signal: controller.signal }), { name: 'AbortError' })
})
test('按需技能仅由白名单工具读取，护栏记录能证明实际加载', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'lexi-tutor-skills-'))
  try {
    await mkdir(join(dir, 'extra'))
    await writeFile(join(dir, 'extra', 'SKILL.md'), '---\nname: extra\ndescription: More guiding support\nphase: chat\nload: on-demand\ndifficulty: any\n---\nAsk about a clue.')
    const script = scripted([[{ id: 'c1', type: 'function', function: { name: 'load_skill', arguments: '{"name":"extra"}' } }], 'What clues can you find?', safe()])
    const result = await (await createTutor({ client: script.client, skillsDir: dir }))({ mode: 'followup', state })
    assert.equal(result.source, 'model')
    assert.deepEqual(result.guard.loadedSkills, ['extra'])
    assert.equal(script.calls[1].messages.find((turn: any) => turn.role === 'tool').content, 'Ask about a clue.')
  } finally { await rm(dir, { recursive: true, force: true }) }
})
test('导师和判定的失败调用均记录安全分类、耗时和可选HTTP状态', async () => {
  for (const code of ['TIMEOUT', 'INVALID_RESPONSE', 'UPSTREAM'] as const) {
    const failure = new ModelError('PRIVATE ERROR BODY AND KEY', code, code === 'UPSTREAM' ? 503 : undefined)
    for (const replies of [[failure], ['What clues can you find?', failure]]) {
      const script = scripted([...replies])
      const result = await (await createTutor({ client: script.client }))({ mode: 'followup', state })
      assert.equal(result.source, 'fallback')
      const calls = result.guard.calls as Array<{ model: string; elapsedMs: number; usage: object; errorCode?: string; status?: number }>
      assert.equal(calls.length, replies.length)
      const failed = calls.at(-1)!
      assert.equal(failed.errorCode, code)
      assert.equal(failed.status, code === 'UPSTREAM' ? 503 : undefined)
      assert.deepEqual(failed.usage, {})
      assert.ok(Number.isFinite(failed.elapsedMs) && failed.elapsedMs >= 0)
      assert.ok(!JSON.stringify(result.guard).includes('PRIVATE'))
      assert.ok(result.guard.reasons.includes(`model-error:${code}`))
    }
  }
})

test('导师限流切换备用，备用草稿仍由判定模型检查后才到学生', async () => {
  const script = scripted([new ModelError('rate-limited', 'UPSTREAM', 429, 60000), 'What detail stood out?', safe()])
  const tutor = await createTutor({
    client: script.client, tutorModel: 'primary', tutorFallbackModels: ['backup'], judgeModel: 'judge',
    modelAttemptTimeoutMs: 2500,
  })
  const result = await tutor({ mode: 'followup', state })
  assert.equal(result.source, 'model')
  assert.equal(result.text, 'What detail stood out?')
  assert.equal(result.guard.attempts, 3)
  assert.equal(result.guard.retries, 0)
  assert.ok(result.guard.reasons.includes('model-switch:draft'))
  assert.ok(Array.isArray(result.guard.calls))
  assert.deepEqual(result.guard.calls.map(({ model, stage, status }) => [model, stage, status]),
    [['primary', 'draft', 429], ['backup', 'draft', undefined], ['judge', 'judge', undefined]])
  assert.ok(script.calls.every(call => call.budget === script.calls[0].budget))
})

test('无效判定可切换模型，明确判定泄漏后只尝试安全重写', async () => {
  const script = scripted([
    'Leo is lonely. What makes you say that?', '{}', '{"student_answer":"unclear","leaks_answer":true}',
    'Which line supports your idea?', safe('unclear'),
  ])
  const tutor = await createTutor({
    client: script.client, tutorModel: 'primary', judgeModel: 'judge', judgeFallbackModels: ['judge-backup', 'another-judge'],
  })
  const result = await tutor({ mode: 'followup', state })
  assert.equal(result.source, 'repaired')
  assert.equal(result.text, 'Which line supports your idea?')
  assert.deepEqual(script.calls.map(call => call.model), ['primary', 'judge', 'judge-backup', 'primary', 'judge'])
  assert.ok(result.guard.reasons.includes('leaks-answer'))
  assert.ok(result.guard.reasons.includes('model-switch:judge'))
})
