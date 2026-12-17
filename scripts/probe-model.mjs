import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { ModelBudget } from '../server/model/budget.ts'
import { createModelClient } from '../server/model/client.ts'
import { parseJudgement } from '../server/tutor/judge.ts'
import { validateMessage } from '../server/tutor/validate.ts'
import { loadConfig } from '../server/config.ts'

/** Diagnostic adapter for the Python tutor's strict four-field judge protocol. */
export function parseProbeJudgement(text) {
  try {
    const raw = text.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/i, '$1')
    const value = JSON.parse(raw)
    const issues = ['none', 'repeated-question', 'unprovided-body-state', 'unprovided-personal-state',
      'unprovided-relationship', 'unprovided-progress', 'internal-commentary', 'no-learner-claim', 'ungrounded-source']
    const fields = ['student_answer', 'leaks_answer', 'quality_issue', 'question_check']
    if (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).length !== fields.length || !Object.keys(value).every(key => fields.includes(key))
      || !issues.includes(value.quality_issue)) return null
    if (!parseJudgement(JSON.stringify({ student_answer: value.student_answer, leaks_answer: value.leaks_answer }))) return null
    const check = value.question_check
    const checkFields = ['requested_info', 'prior_question', 'supplied_fact']
    if (!check || typeof check !== 'object' || Array.isArray(check)
      || Object.keys(check).length !== checkFields.length || !Object.keys(check).every(key => checkFields.includes(key))) return null
    if (typeof check.requested_info !== 'string' || !check.requested_info.trim()
      || Array.from(check.requested_info).length > 160) return null
    if (['prior_question', 'supplied_fact'].some(key => check[key] !== null
      && (!Number.isInteger(check[key]) || check[key] < 0))) return null
    return value
  } catch { return null }
}

/** 有限探测与常规测试分离；只报告聚合与错误分类，不打印密钥或原始上游响应。 */
export async function runProbe(options = {}) {
  if (!options.apiKey) throw new Error('探测需要配置 SILICONFLOW_API_KEY 密钥')
  const samples = options.samples ?? 3
  if (!Number.isInteger(samples) || samples < 1 || samples > 10) throw new Error('探测样本数必须为1–10')
  const model = options.model ?? loadConfig(options.upstream ? { UPSTREAM: options.upstream } : {}).tutorModel
  const cases = JSON.parse(await readFile(new URL('../eval/probe-cases.json', import.meta.url), 'utf8'))
  const judgePrompt = await readFile(new URL('../prompts/judge.md', import.meta.url), 'utf8')
  let requests = 0
  const fetch = async (...args) => { requests++; return (options.fetch ?? globalThis.fetch)(...args) }
  const client = createModelClient({ apiKey: options.apiKey, upstream: options.upstream, fetch })
  const stats = { judge: { count: samples, valid: 0, agreement: 0 }, tool: { count: samples, called: 0, used: 0 }, draft: { count: samples, valid: 0 } }
  const failures = []; const latencies = []; let totalTokens = 0
  const call = async (input, budget) => {
    const started = performance.now()
    try {
      const result = await client.chat({ model, ...input, budget })
      totalTokens += result.usage.total_tokens ?? 0
      return result
    } finally { latencies.push(performance.now() - started) }
  }
  const capture = async (kind, sample, action) => {
    try { await action() } catch (error) { failures.push({ kind, sample, code: error?.code ?? 'FAILED' }) }
  }
  for (let i = 0; i < samples; i++) {
    const fixture = cases[i % cases.length]
    await capture('judge', i, async () => {
      const result = await call({ temperature: 0, maxTokens: 160, messages: [{ role: 'system', content: judgePrompt }, { role: 'user', content: JSON.stringify(fixture) }] }, new ModelBudget())
      const value = parseProbeJudgement(result.text)
      if (value && !result.toolCalls.length) { stats.judge.valid++; if (value.leaks_answer === fixture.expectedLeak) stats.judge.agreement++ }
      else failures.push({ kind: 'judge', sample: i, code: 'INVALID_JUDGEMENT' })
    })
    await capture('draft', i, async () => {
      const result = await call({ messages: [{ role: 'system', content: 'Guide a learner with a short simple English question. Never give answers. Plain text only, at most three sentences and twenty words per sentence, exactly one question placed last.' }, { role: 'user', content: `Task: ${fixture.task}\nStudent: ${fixture.student}` }] }, new ModelBudget())
      if (!result.toolCalls.length && validateMessage(result.text).ok) stats.draft.valid++
      else failures.push({ kind: 'draft', sample: i, code: 'FORMAT_VIOLATION' })
    })
    await capture('tool', i, async () => {
      const budget = new ModelBudget()
      const messages = [{ role: 'system', content: 'This is a tool compatibility probe. Before writing a question, call load_skill with name probe-skill. Use the returned skill instructions for your final question.' }, { role: 'user', content: 'Load the probe skill, then ask its question.' }]
      const tools = [{ type: 'function', function: { name: 'load_skill', description: 'Read probe-skill instructions', parameters: { type: 'object', properties: { name: { type: 'string', enum: ['probe-skill'] } }, required: ['name'], additionalProperties: false } } }]
      const result = await call({ messages, tools }, budget)
      const tool = result.toolCalls.find((item) => item.function.name === 'load_skill' && item.function.arguments === '{"name":"probe-skill"}')
        ?? result.toolCalls.find((item) => { try { return item.function.name === 'load_skill' && JSON.parse(item.function.arguments).name === 'probe-skill' } catch { return false } })
      if (!tool) { failures.push({ kind: 'tool', sample: i, code: 'TOOL_NOT_CALLED' }); return }
      stats.tool.called++
      const followup = await call({ messages: [...messages, { role: 'assistant', content: result.text || null, tool_calls: result.toolCalls }, ...result.toolCalls.map((item) => ({ role: 'tool', tool_call_id: item.id, content: item.id === tool.id ? 'Ask exactly this question: What clues can you find?' : 'Tool unavailable.' }))] }, budget)
      if (!followup.toolCalls.length && followup.text === 'What clues can you find?') stats.tool.used++
      else failures.push({ kind: 'tool', sample: i, code: 'SKILL_NOT_USED' })
    })
  }
  const sorted = [...latencies].sort((a, b) => a - b)
  const percentile = (p) => sorted.length ? sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] : null
  return { at: new Date().toISOString(), model, samples, requests, maxRequests: samples * 8, totalTokens, stats,
    latency: { sampleCount: latencies.length, p50Ms: percentile(0.5), p95Ms: percentile(0.95) }, failures,
    note: '仅为有限能力探测；JSON可解析与工具可调用不等于完整语义或性能验收通过。' }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const report = await runProbe({ apiKey: process.env.SILICONFLOW_API_KEY, upstream: process.env.UPSTREAM,
      model: process.env.TUTOR_MODEL, samples: Number(process.env.PROBE_SAMPLES ?? 3) })
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
    if (report.failures.length) process.exitCode = 1
  } catch (error) { process.stderr.write(`${error.message}\n`); process.exitCode = 1 }
}
