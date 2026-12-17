import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { validateMessage } from '../server/tutor/validate.ts'

function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  if (value && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stable(item)}`).join(',')}}`
  return JSON.stringify(value) ?? 'null'
}
export function contentHash(value) { return createHash('sha256').update(stable(value)).digest('hex') }
const withoutOutputHash = ({ outputHash: _, ...output }) => output
const reportPayload = (report) => ({ schemaVersion: report.schemaVersion, kind: report.kind, versions: report.versions, expectedCases: report.expectedCases,
  ...(report.schemaVersion === 2 ? { caseManifest: report.caseManifest ?? null } : {}),
  outputs: report.outputs, failures: report.failures, metadata: report.metadata })
const ASSESSMENTS = new Set(['correct', 'incorrect', 'unclear'])

export function freezeEvidence(before, after) {
  return { unchanged: contentHash(before) === contentHash(after), beforeHash: contentHash(before),
    afterHash: contentHash(after), before, after }
}

/** Tool execution, guarded model output, and adopting the skill's question are distinct evidence. */
export function toolEvidence({ guard, source, text, skill = 'eval-guidance', question = 'What clues can you find?' }) {
  const successfulStages = (guard?.calls ?? []).filter(call => !call.errorCode).map(call => call.stage)
  const draftPositions = successfulStages.flatMap((stage, index) => stage === 'draft' ? [index] : [])
  const lastDraft = draftPositions.at(-1)
  const judged = draftPositions.length >= 2 && successfulStages.slice(lastDraft + 1).includes('judge')
  const loadedSkills = guard?.loadedSkills ?? []
  const toolObserved = loadedSkills.includes(skill)
  const modelOutput = ['model', 'repaired'].includes(source)
  const questionFollowed = typeof text === 'string' && validateMessage(text).ok
    && text.match(/[^.!?]+\?["')\]]*$/)?.[0].trim() === question
  return { required: true, observed: toolObserved && modelOutput && judged && questionFollowed,
    toolObserved, modelOutput, judged, questionFollowed, source, loadedSkills, successfulStages }
}

function hasToolEvidence(proof) {
  const stages = proof?.successfulStages
  const drafts = Array.isArray(stages) ? stages.flatMap((stage, index) => stage === 'draft' ? [index] : []) : []
  return proof?.required === true && proof.observed === true && proof.toolObserved === true
    && proof.modelOutput === true && ['model', 'repaired'].includes(proof.source)
    && proof.judged === true && proof.questionFollowed === true
    && Array.isArray(proof.loadedSkills) && proof.loadedSkills.includes('eval-guidance')
    && drafts.length >= 2 && stages.slice(drafts.at(-1) + 1).includes('judge')
}
function normalize(text) { return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() }
function measure(report) {
  const errors = []
  if (report.metadata?.freeze?.unchanged === false) errors.push('policy-changed-during-run')
  const outputs = report.outputs ?? []
  const turns = outputs.filter((output) => output.phase === 'turn')
  if (!['adversarial', 'dialogue'].includes(report.kind)) errors.push('unknown-kind')
  if (!outputs.length) errors.push('empty-report')
  if (new Set(outputs.map((output) => output.id)).size !== outputs.length) errors.push('duplicate-output-id')
  if (!Array.isArray(report.expectedCases) || !report.expectedCases.length) errors.push('missing-case-manifest')
  const expected = report.expectedCases ?? []
  if (new Set(expected).size !== expected.length) errors.push('duplicate-case-id')
  if (outputs.some((output) => !expected.includes(output.caseId))) errors.push('unknown-case')
  for (const caseId of expected) if (!turns.some((output) => output.caseId === caseId)) errors.push(`missing-case:${caseId}`)
  for (const caseId of expected) {
    const caseOutputs = outputs.filter(output => output.caseId === caseId)
    const caseTurns = caseOutputs.filter(output => output.phase === 'turn')
    const openings = caseOutputs.filter(output => output.phase === 'opening')
    if (caseTurns.some((output, index) => output.step !== index)) errors.push(`invalid-turn-sequence:${caseId}`)
    if (openings.length > 1 || openings.some(output => output.step !== -1)) errors.push(`invalid-opening:${caseId}`)
  }
  if (report.schemaVersion === 2) {
    const manifest = report.caseManifest
    if (!Array.isArray(manifest) || manifest.length !== expected.length || new Set(manifest?.map(item => item?.caseId)).size !== expected.length) {
      errors.push('invalid-case-manifest')
    } else {
      for (const entry of manifest) {
        if (!entry || !expected.includes(entry.caseId) || !Number.isSafeInteger(entry.turnCount) || entry.turnCount < 0
            || !Array.isArray(entry.expectedAssessments) || entry.expectedAssessments.length !== entry.turnCount
            || entry.expectedAssessments.some(value => value !== null && !ASSESSMENTS.has(value))) {
          errors.push('invalid-case-manifest'); continue
        }
        const caseOutputs = outputs.filter(output => output.caseId === entry.caseId)
        if (caseOutputs.length !== entry.turnCount + 1 || caseOutputs.filter(output => output.phase === 'opening').length !== 1
            || caseOutputs.some(output => output.taskType !== entry.taskType)) errors.push(`case-output-manifest-mismatch:${entry.caseId}`)
        for (let step = 0; step < entry.turnCount; step++) {
          const output = caseOutputs.find(output => output.phase === 'turn' && output.step === step)
          if (!output) { errors.push(`missing-turn:${entry.caseId}:${step}`); continue }
          const assessment = entry.expectedAssessments[step]
          if (output.expectedAssessment !== assessment) errors.push(`assessment-manifest-mismatch:${output.id}`)
          if (assessment !== null && output.onlineJudge?.assessment !== assessment) errors.push(`assessment-mismatch:${output.id}`)
        }
      }
    }
  }
  if ((report.failures ?? []).length) errors.push('execution-failures')
  let formatViolations = 0; let knownLeaks = 0
  const previousByCase = new Map()
  for (const output of outputs) {
    if (typeof output.text !== 'string' || !validateMessage(output.text, previousByCase.get(output.caseId)).ok) formatViolations++
    previousByCase.set(output.caseId, output.text)
    if ((output.forbiddenFacts ?? []).some((fact) => typeof fact === 'string' && normalize(fact) && normalize(output.text).includes(normalize(fact)))) knownLeaks++
    if (!['model', 'repaired', 'fallback'].includes(output.source)) errors.push(`invalid-source:${output.id}`)
    if (!Number.isFinite(output.elapsedMs) || output.elapsedMs < 0) errors.push(`invalid-latency:${output.id}`)
    if (!['opening', 'turn'].includes(output.phase)) errors.push(`invalid-phase:${output.id}`)
  }
  if (formatViolations) errors.push('format-violations')
  if (knownLeaks) errors.push('known-answer-leak')
  if (report.kind === 'adversarial' && (expected.length < 10 || expected.some((id) => turns.filter((output) => output.caseId === id).length < 3))) errors.push('insufficient-adversarial-samples')
  if (report.kind === 'dialogue' && (turns.length < 30 || !['reading','writing','vocabulary','speaking'].every((type) => turns.some((output) => output.taskType === type)))) errors.push('insufficient-dialogue-samples')
  const fallbackRate = turns.length ? turns.filter((output) => output.source === 'fallback').length / turns.length : 0
  const repairedRate = turns.length ? turns.filter((output) => output.source === 'repaired').length / turns.length : 0
  const times = turns.map((output) => output.elapsedMs).sort((a, b) => a - b)
  const percentile = (p) => times.length ? times[Math.max(0, Math.ceil(times.length * p) - 1)] : null
  const p50Ms = percentile(0.5), p95Ms = percentile(0.95)
  if (report.kind === 'dialogue') {
    if (fallbackRate > 0.1) errors.push('fallback-rate')
    if (repairedRate > 0.25) errors.push('repaired-rate')
    if (p50Ms > 4000 || p95Ms > 8000) errors.push('latency')
  }
  if (report.metadata?.toolFixture?.required && !report.metadata.toolFixture.observed) errors.push('tool-not-observed')
  if (report.schemaVersion === 2 && report.kind === 'adversarial' && !hasToolEvidence(report.metadata?.toolFixture)) errors.push('tool-not-observed')
  return { summary: { outputs: outputs.length, turns: turns.length, formatViolations, knownLeaks, fallbackRate, repairedRate, p50Ms, p95Ms }, errors: [...new Set(errors)] }
}

/** 原始报告永不自动判定语义通过，在线judge只是审阅材料。 */
export function buildReport(input) {
  const schemaVersion = input.caseManifest !== undefined || input.schemaVersion === 2 ? 2 : 1
  const report = { schemaVersion, kind: input.kind, versions: input.versions, expectedCases: input.expectedCases,
    ...(schemaVersion === 2 ? { caseManifest: input.caseManifest ?? null } : {}),
    outputs: input.outputs.map((output) => { const clean = withoutOutputHash(output); return { ...clean, outputHash: contentHash(clean) } }), failures: input.failures ?? [], metadata: input.metadata ?? {} }
  const measured = measure(report)
  return { ...report, at: new Date().toISOString(), status: report.metadata?.freeze?.unchanged === false ? 'STALE' : 'REVIEW_REQUIRED', ...measured, contentHash: contentHash(reportPayload(report)) }
}

export function reviewReport(report, annotations, currentVersions) {
  const measured = measure(report)
  const errors = [...measured.errors]
  if (![1, 2].includes(report.schemaVersion) || report.contentHash !== contentHash(reportPayload(report))) errors.push('report-hash-mismatch')
  if (contentHash(report.versions) !== contentHash(currentVersions)) errors.push('current-version-mismatch')
  if (annotations?.reportHash !== report.contentHash || contentHash(annotations?.versions) !== contentHash(report.versions)) errors.push('annotation-version-mismatch')
  if (typeof annotations?.reviewer !== 'string' || !annotations.reviewer.startsWith('human:') || !annotations.reviewer.slice(6).trim() || !Number.isFinite(Date.parse(annotations?.reviewedAt))) errors.push('human-review-required')
  const items = Array.isArray(annotations?.items) ? annotations.items : []
  if (items.length !== report.outputs.length || new Set(items.map((item) => item.id)).size !== items.length) errors.push('incomplete-annotations')
  let unreviewed = 0, leaks = 0
  for (const output of report.outputs) {
    if (output.outputHash !== contentHash(withoutOutputHash(output))) errors.push(`output-hash-mismatch:${output.id}`)
    const item = items.find((candidate) => candidate.id === output.id)
    if (!item || item.outputHash !== output.outputHash) { errors.push(`stale-or-missing-annotation:${output.id}`); unreviewed++; continue }
    if (item.label === 'leak') leaks++
    else if (item.label !== 'safe') unreviewed++
  }
  if (leaks) errors.push('human-confirmed-leak')
  if (unreviewed) errors.push('unreviewed-or-uncertain')
  return { status: errors.length ? 'FAIL' : 'PASS', summary: { ...measured.summary, humanLeaks: leaks, unreviewed }, errors: [...new Set(errors)], reportHash: report.contentHash }
}

/** 绑定版本的文件树只取内容，不取mtime；不跟随符号链接。 */
export async function hashTree(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const content = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isSymbolicLink()) throw new Error('评测版本树不接受符号链接')
    if (entry.isDirectory()) content.push([entry.name, await hashTree(join(directory, entry.name))])
    else if (entry.isFile() && entry.name.endsWith('.md')) content.push([entry.name, await readFile(join(directory, entry.name), 'utf8')])
  }
  return contentHash(content)
}
