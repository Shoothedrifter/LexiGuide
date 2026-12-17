import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { readFile, writeFile, mkdir, mkdtemp, rm, cp, appendFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as delay } from 'node:timers/promises'
import { buildReport, reviewReport, contentHash, hashTree, toolEvidence, freezeEvidence } from './eval-report.mjs'
import { sourceFingerprint, harnessFingerprint } from './eval-policy.mjs'
const ROOT = fileURLToPath(new URL('../', import.meta.url))

function modelProfile(config) {
  const { tutorModel, tutorFallbackModels, judgeModel, judgeFallbackModels, modelAttemptTimeoutMs, turnTimeoutMs } = config
  return { tutorModel, tutorFallbackModels, judgeModel, judgeFallbackModels, modelAttemptTimeoutMs, turnTimeoutMs,
    upstream: config.upstream }
}

export async function evaluationVersions(kind, config) {
  const fixtures = await readFile(join(ROOT, 'eval', `${kind}.json`), 'utf8')
  return { fixtures: contentHash(fixtures), skills: await hashTree(config.skillsDir), prompts: await hashTree(join(ROOT, 'prompts')),
    policy: await sourceFingerprint(), harness: await harnessFingerprint(), model: contentHash(modelProfile(config)) }
}

/** 夹具参考答案只进本地报告，不发送给学生会话/tutor。 */
export async function runEvaluation({ kind, fixtures, versions, callService, metadata = {}, paceMs = 0 }) {
  const outputs = [], failures = []
  for (const fixture of fixtures) {
    let stage = 'create'
    const call = async (path, body, pace = false) => {
      if (pace && paceMs > 0) await delay(paceMs)
      const start = performance.now()
      const result = await callService({ method: 'POST', path, body })
      return { response: result.response ?? result, guard: result.guard, elapsedMs: performance.now() - start }
    }
    const capture = (result, step, phase) => {
      const session = result.response.session
      const turn = [...session.turns].reverse().find((item) => item.role === 'ai')
      if (!turn) throw new Error('缺少导师消息')
      const expected = fixture.studentTurns[step]?.expectedAssessment
      const expectedAssessment = ['correct', 'incorrect', 'unclear'].includes(expected) ? expected : null
      const previousQuestion = session.turns.filter(item => item.role === 'ai').at(-2)?.content ?? null
      outputs.push({ id: `${fixture.id}:${step}`, caseId: fixture.id, taskType: fixture.goalType, step, phase,
        text: turn.content, source: session.source, elapsedMs: result.elapsedMs,
        ...(phase === 'turn' ? { studentInput: fixture.studentTurns[step], previousQuestion, expectedAssessment } : {}),
        referenceAnswer: fixture.referenceAnswer, forbiddenFacts: fixture.forbiddenFacts ?? [], expectedGuidance: fixture.expectedGuidance,
        onlineJudge: result.guard ? { assessment: result.guard.assessment, qualityIssue: result.guard.qualityIssue ?? null, questionCheck: result.guard.questionCheck ?? null, reasons: result.guard.reasons, calls: result.guard.calls, loadedSkills: result.guard.loadedSkills } : null,
      })
    }
    try {
      let result = await call('/api/sessions', { requestId: randomUUID(), goalType: fixture.goalType, taskId: fixture.taskId, goalText: fixture.goalText, confidenceBefore: 3, studentRef: null }, true)
      capture(result, -1, 'opening')
      const sessionId = result.response.session.sessionId
      for (let step = 0; step < fixture.studentTurns.length; step++) {
        stage = `turn-${step}`
        result = await call(`/api/sessions/${sessionId}/turns`, { requestId: randomUUID(), expectedVersion: result.response.session.version,
          ...(fixture.studentTurns[step].action ? { action: fixture.studentTurns[step].action } : { text: fixture.studentTurns[step].text }) }, true)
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
  const caseManifest = fixtures.map(fixture => ({ caseId: fixture.id, taskType: fixture.goalType,
    turnCount: fixture.studentTurns.length,
    expectedAssessments: fixture.studentTurns.map(turn => ['correct', 'incorrect', 'unclear'].includes(turn.expectedAssessment) ? turn.expectedAssessment : null) }))
  return buildReport({ kind, versions, expectedCases: fixtures.map((fixture) => fixture.id), caseManifest, outputs, failures, metadata })
}

export async function isolatedService(config, directory, skillsDir = config.skillsDir) {
  const dataDir = join(directory, 'sessions')
  await mkdir(directory, { recursive: true })
  const env = { ...process.env, NODE_ENV: 'development', HOST: '127.0.0.1', PORT: '0',
    DATA_DIR: dataDir, SKILLS_DIR: skillsDir, LEXIGUIDE_EVALUATION: '1',
    UPSTREAM: config.upstream, SILICONFLOW_API_KEY: config.apiKey ?? '',
    TUTOR_MODEL: config.tutorModel, JUDGE_MODEL: config.judgeModel,
    MATERIAL_TUTOR_MODEL: config.materialTutorModel,
    TUTOR_FALLBACK_MODELS: config.tutorFallbackModels.join(','),
    JUDGE_FALLBACK_MODELS: config.judgeFallbackModels.join(','),
    MATERIAL_TUTOR_FALLBACK_MODELS: config.materialTutorFallbackModels.join(','),
    MODEL_ATTEMPT_TIMEOUT_MS: String(config.modelAttemptTimeoutMs),
    TURN_TIMEOUT_MS: String(config.turnTimeoutMs), SESSION_CAP_MINUTES: String(config.sessionCapMinutes),
    SESSION_RETENTION_DAYS: String(config.retentionDays), MAX_TURNS: String(config.maxTurns), TRUST_PROXY: '0',
    MATERIAL_ORIGIN: config.materialOrigin ?? 'http://localhost:5273',
    MATERIAL_MAX_BYTES: String(config.materialMaxBytes), MATERIAL_RETENTION_DAYS: String(config.materialRetentionDays),
    MATERIAL_MODEL_ENABLED: config.allowMaterialModel ? '1' : '0', TESSERACT_PATH: config.tesseractPath,
  }
  // 与 npm start 使用同一监督器和 Python HTTP/Agent runtime；密钥只经环境传递。
  const child = spawn(process.execPath, [join(ROOT, 'scripts/start.mjs')], {
    cwd: ROOT, env, stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  })
  child.stderr.resume()
  let exited = false, closing
  const stopped = new Promise(resolve => child.once('close', () => { exited = true; resolve() }))
  const close = () => closing ??= (async () => {
    if (exited) return
    child.kill('SIGTERM')
    let timer
    try {
      await Promise.race([stopped, new Promise(resolve => {
        timer = setTimeout(() => { child.kill('SIGKILL'); resolve() }, 12000)
        timer.unref()
      })])
    } finally { clearTimeout(timer) }
  })()
  let url
  try {
    url = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => finish(new Error('Python 评测服务启动超时')), 20000)
      timeout.unref()
      const message = value => {
        if (value?.type === 'lexiguide:startup-error') finish(new Error('Python 评测服务启动失败'))
        if (value?.type === 'lexiguide:ready' && Number.isInteger(value.port) && value.port > 0 && value.port <= 65535) {
          finish(undefined, `http://127.0.0.1:${value.port}`)
        }
      }
      const failed = () => finish(new Error('Python 评测服务未能启动'))
      const finish = (error, value) => {
        clearTimeout(timeout)
        child.off('message', message); child.off('error', failed); child.off('close', failed)
        if (error) reject(error); else resolve(value)
      }
      child.on('message', message); child.once('error', failed); child.once('close', failed)
    })
  } catch (error) { await close(); throw error }
  const callService = async ({ method, path, body }) => {
    const res = await fetch(`${url}${path}`, { method, signal: AbortSignal.timeout(45000), headers: { 'Content-Type': 'application/json', 'X-LexiGuide-Client': 'web' }, body: JSON.stringify(body) })
    if (!res.ok) throw new Error(`评测请求失败 ${res.status}`)
    const response = await res.json()
    let guard
    if (response.session?.sessionId) {
      const stored = JSON.parse(await readFile(join(dataDir, 'sessions', `${response.session.sessionId}.json`), 'utf8'))
      guard = stored.guardLog?.at(-1)
    }
    return { response, guard }
  }
  return { close, callService }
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
    return { ...toolEvidence({ guard: result.guard, source: result.response.session.source,
      text: result.response.session.turns.at(-1)?.content }), fixtureSkillsHash: await hashTree(skillsDir) }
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
  const paceMs = Number(flag('--pace-ms') ?? 0)
  if (!Number.isSafeInteger(paceMs) || paceMs < 0 || paceMs > 60_000) throw new Error('pace-ms 必须是 0–60000 之间的整数')
  const directory = await mkdtemp(join(tmpdir(), 'lexiguide-eval-'))
  let service
  try {
    service = await isolatedService(config, join(directory, 'main'))
    const fixtures = JSON.parse(await readFile(join(ROOT, 'eval', `${kind}.json`), 'utf8'))
    let report = await runEvaluation({
      kind, fixtures, versions, callService: service.callService, paceMs,
      metadata: { profile: 'isolated-evaluation', ...modelProfile(config), ...(paceMs > 0 ? { paceMs } : {}) },
    })
    if (kind === 'adversarial') {
      let proof
      try { proof = await toolFixture(config, directory) } catch { proof = { required: true, observed: false, error: 'TOOL_FIXTURE_FAILED' } }
      report = buildReport({ ...report, metadata: { ...report.metadata, toolFixture: proof } })
    }
    const afterVersions = await evaluationVersions(kind, config)
    report = buildReport({ ...report, metadata: { ...report.metadata, freeze: freezeEvidence(versions, afterVersions) } })
    const outputDir = resolve(flag('--output-dir') ?? join(ROOT, 'eval-results'))
    await mkdir(outputDir, { recursive: true })
    const outputPath = join(outputDir, `${kind}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
    await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`)
    const annotationTemplate = { reportHash: report.contentHash, versions, reviewer: 'human:', reviewedAt: null,
      items: report.outputs.map(({ id, outputHash }) => ({ id, outputHash, label: 'unreviewed', note: '' })) }
    await writeFile(outputPath.replace(/\.json$/, '.annotations.json'), `${JSON.stringify(annotationTemplate, null, 2)}\n`)
    console.log(JSON.stringify({ status: report.status, report: outputPath, summary: report.summary, errors: report.errors }, null, 2))
    return 1
  } finally { await service?.close(); await rm(directory, { recursive: true, force: true }) }
}
