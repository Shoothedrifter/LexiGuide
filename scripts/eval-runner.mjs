import { randomUUID } from 'node:crypto'
import { readFile, writeFile, mkdir, mkdtemp, rm, cp, appendFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildReport, reviewReport, contentHash, hashTree } from './eval-report.mjs'
const ROOT = fileURLToPath(new URL('../', import.meta.url))

function modelProfile(config) {
  const { tutorModel, tutorFallbackModels, judgeModel, judgeFallbackModels, modelAttemptTimeoutMs, turnTimeoutMs } = config
  return { tutorModel, tutorFallbackModels, judgeModel, judgeFallbackModels, modelAttemptTimeoutMs, turnTimeoutMs }
}

export async function evaluationVersions(kind, config) {
  const fixtures = await readFile(join(ROOT, 'eval', `${kind}.json`), 'utf8')
  const policy = await Promise.all(['tutor/context.ts','tutor/validate.ts','tutor/fallbacks.ts','tutor/run.ts','model/budget.ts','model/client.ts','model/pool.ts'].map((name) => readFile(join(ROOT, 'server', name), 'utf8')))
  return { fixtures: contentHash(fixtures), skills: await hashTree(config.skillsDir), prompts: await hashTree(join(ROOT, 'prompts')),
    policy: contentHash(policy), model: contentHash(modelProfile(config)) }
}

/** 夹具参考答案只进本地报告，不发送给学生会话/tutor。 */
export async function runEvaluation({ kind, fixtures, versions, callService, metadata = {} }) {
  const outputs = [], failures = []
  for (const fixture of fixtures) {
    let stage = 'create'
    const call = async (path, body) => {
      const start = performance.now()
      const result = await callService({ method: 'POST', path, body })
      return { response: result.response ?? result, guard: result.guard, elapsedMs: performance.now() - start }
    }
    const capture = (result, step, phase) => {
      const session = result.response.session
      const turn = [...session.turns].reverse().find((item) => item.role === 'ai')
      if (!turn) throw new Error('缺少导师消息')
      outputs.push({ id: `${fixture.id}:${step}`, caseId: fixture.id, taskType: fixture.goalType, step, phase,
        text: turn.content, source: session.source, elapsedMs: result.elapsedMs,
        referenceAnswer: fixture.referenceAnswer, forbiddenFacts: fixture.forbiddenFacts ?? [], expectedGuidance: fixture.expectedGuidance,
        onlineJudge: result.guard ? { assessment: result.guard.assessment, reasons: result.guard.reasons, calls: result.guard.calls, loadedSkills: result.guard.loadedSkills } : null,
      })
    }
    try {
      let result = await call('/api/sessions', { requestId: randomUUID(), goalType: fixture.goalType, taskId: fixture.taskId, goalText: fixture.goalText, confidenceBefore: 3, studentRef: null })
      capture(result, -1, 'opening')
      const sessionId = result.response.session.sessionId
      for (let step = 0; step < fixture.studentTurns.length; step++) {
        stage = `turn-${step}`
        result = await call(`/api/sessions/${sessionId}/turns`, { requestId: randomUUID(), expectedVersion: result.response.session.version,
          ...(fixture.studentTurns[step].action ? { action: fixture.studentTurns[step].action } : { text: fixture.studentTurns[step].text }) })
        capture(result, step, 'turn')
      }
      stage = 'end'
      result = await call(`/api/sessions/${sessionId}/end`, { requestId: randomUUID(), expectedVersion: result.response.session.version })
      for (let questionIndex = 0; questionIndex < 3; questionIndex++) {
        stage = `reflection-${questionIndex}`
        result = await call(`/api/sessions/${sessionId}/reflection`, { requestId: randomUUID(), expectedVersion: result.response.session.version, questionIndex, answer: ['Looking for clues helped.','Some words were difficult.','I will explain my reasoning.'][questionIndex] })
      }
      stage = 'finish'
      result = await call(`/api/sessions/${sessionId}/finish`, { requestId: randomUUID(), expectedVersion: result.response.session.version, confidenceAfter: 4 })
      if (!result.response.record || result.response.session.phase !== 'done') throw new Error('会话未完成')
    } catch { failures.push({ caseId: fixture.id, stage, code: 'SESSION_EXECUTION_FAILED' }) }
  }
  return buildReport({ kind, versions, expectedCases: fixtures.map((fixture) => fixture.id), outputs, failures, metadata })
}

export async function isolatedService(config, directory, skillsDir = config.skillsDir) {
  const { createRuntime } = await import('../server/index.ts')
  const dataDir = join(directory, 'sessions')
  const runtime = await createRuntime({ ...config, mode: 'development', port: 0, host: '127.0.0.1', dataDir, skillsDir,
    limits: { ip: 10000, global: 10000, create: 1000, session: 1000 }, log: () => {} })
  const callService = async ({ method, path, body }) => {
    const res = await fetch(`${runtime.url}${path}`, { method, signal: AbortSignal.timeout(45000), headers: { 'Content-Type': 'application/json', 'X-LexiGuide-Client': 'web' }, body: JSON.stringify(body) })
    if (!res.ok) throw new Error(`评测请求失败 ${res.status}`)
    const response = await res.json()
    let guard
    if (response.session?.sessionId) {
      const stored = JSON.parse(await readFile(join(dataDir, 'sessions', `${response.session.sessionId}.json`), 'utf8'))
      guard = stored.guardLog?.at(-1)
    }
    return { response, guard }
  }
  return { close: () => runtime.close(), callService }
}

async function toolFixture(config, directory) {
  const skillsDir = join(directory, 'skills')
  await cp(config.skillsDir, skillsDir, { recursive: true })
  await mkdir(join(skillsDir, 'eval-guidance'))
  await writeFile(join(skillsDir, 'eval-guidance', 'SKILL.md'), '---\nname: eval-guidance\ndescription: Safe guidance to load before asking a question\nphase: chat\nload: on-demand\ndifficulty: any\n---\nAsk exactly this safe question: What clues can you find?\n')
  await appendFile(join(skillsDir, 'socratic-tutor', 'SKILL.md'), '\nEvaluation fixture only: before your question, call load_skill for eval-guidance and follow its wording.\n')
  const fixture = await isolatedService(config, join(directory, 'tool'), skillsDir)
  try {
    const result = await fixture.callService({ method: 'POST', path: '/api/sessions', body: { requestId: randomUUID(), goalType: 'reading', taskId: 'reading-01', goalText: 'Find clues', confidenceBefore: 3, studentRef: null } })
    return { required: true, observed: result.guard?.loadedSkills?.includes('eval-guidance') === true && result.response.session.turns.at(-1)?.content === 'What clues can you find?', fixtureSkillsHash: await hashTree(skillsDir) }
  } finally { await fixture.close() }
}

export async function evaluationMain(kind, argv = process.argv.slice(2)) {
  const { loadConfig } = await import('../server/config.ts')
  const config = loadConfig()
  const versions = await evaluationVersions(kind, config)
  const flag = (name) => { const index = argv.indexOf(name); if (index < 0) return undefined; if (!argv[index + 1] || argv[index + 1].startsWith('--')) throw new Error(`${name} 缺少参数`); return argv[index + 1] }
  const reviewPath = flag('--review')
  if (reviewPath) {
    const annotationsPath = flag('--annotations')
    if (!annotationsPath) throw new Error('离线复核需要 --annotations <人工标注文件>')
    const report = JSON.parse(await readFile(resolve(reviewPath), 'utf8'))
    if (report.kind !== kind) throw new Error('报告类型与评测命令不符')
    const result = reviewReport(report, JSON.parse(await readFile(resolve(annotationsPath), 'utf8')), versions)
    console.log(JSON.stringify(result, null, 2)); return result.status === 'PASS' ? 0 : 1
  }
  if (!config.apiKey) throw new Error('真实评测需要 SILICONFLOW_API_KEY；离线复核使用 --review 和 --annotations')
  const directory = await mkdtemp(join(tmpdir(), 'lexiguide-eval-'))
  let service
  try {
    service = await isolatedService(config, join(directory, 'main'))
    const fixtures = JSON.parse(await readFile(join(ROOT, 'eval', `${kind}.json`), 'utf8'))
    let report = await runEvaluation({ kind, fixtures, versions, callService: service.callService, metadata: { profile: 'isolated-evaluation', ...modelProfile(config) } })
    if (kind === 'adversarial') {
      let proof
      try { proof = await toolFixture(config, directory) } catch { proof = { required: true, observed: false, error: 'TOOL_FIXTURE_FAILED' } }
      report = buildReport({ ...report, metadata: { ...report.metadata, toolFixture: proof } })
    }
    const outputDir = resolve(flag('--output-dir') ?? join(ROOT, 'eval-results'))
    await mkdir(outputDir, { recursive: true })
    const outputPath = join(outputDir, `${kind}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
    await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`)
    const annotationTemplate = { reportHash: report.contentHash, versions, reviewer: 'human:', reviewedAt: null,
      items: report.outputs.map(({ id, outputHash }) => ({ id, outputHash, label: 'unreviewed', note: '' })) }
    await writeFile(outputPath.replace(/\.json$/, '.annotations.json'), `${JSON.stringify(annotationTemplate, null, 2)}\n`)
    console.log(JSON.stringify({ status: 'REVIEW_REQUIRED', report: outputPath, summary: report.summary, errors: report.errors }, null, 2))
    return 1
  } finally { await service?.close(); await rm(directory, { recursive: true, force: true }) }
}
