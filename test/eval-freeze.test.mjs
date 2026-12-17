import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { sourceFingerprint } from '../scripts/eval-policy.mjs'
import { freezeEvidence, buildReport } from '../scripts/eval-report.mjs'

test('源码指纹动态包含新guard文件且忽略Python缓存', async t => {
  const root = await mkdtemp(join(tmpdir(), 'lexi-freeze-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  await mkdir(join(root, 'backend/lexiguide'), { recursive: true })
  await writeFile(join(root, 'uv.lock'), 'locked')
  await writeFile(join(root, 'backend/lexiguide/agent.py'), 'original')
  const first = await sourceFingerprint(root)
  await mkdir(join(root, 'backend/lexiguide/__pycache__'))
  await writeFile(join(root, 'backend/lexiguide/__pycache__/agent.pyc'), 'cache')
  assert.equal(await sourceFingerprint(root), first)
  await writeFile(join(root, 'backend/lexiguide/quality_guard.py'), 'new guard')
  assert.notEqual(await sourceFingerprint(root), first)
})

test('运行中源码变化显式STALE，冻结证据进入报告hash与错误列表', () => {
  const before = { policy: 'a', fixtures: 'same' }, after = { ...before, policy: 'b' }
  const metadata = { freeze: freezeEvidence(before, after) }
  const report = buildReport({ kind: 'dialogue', versions: before, expectedCases: ['case'],
    outputs: [{ id: 'case:0', caseId: 'case', phase: 'turn', step: 0, taskType: 'reading',
      source: 'model', text: 'Which clue could help?', elapsedMs: 1 }], metadata })
  assert.equal(report.status, 'STALE')
  assert.ok(report.errors.includes('policy-changed-during-run'))
  assert.equal(report.metadata.freeze.unchanged, false)
  assert.equal(freezeEvidence(before, before).unchanged, true)
})
