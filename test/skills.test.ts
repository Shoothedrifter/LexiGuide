import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadSkills } from '../server/skills/loader.ts'
async function fixture(body: string) { const dir = await mkdtemp(join(tmpdir(), 'lexi-skills-')); await mkdir(join(dir, 'test')); await writeFile(join(dir, 'test', 'SKILL.md'), body); return dir }
const valid = '---\nname: test\ndescription: A test skill\nphase: chat\nload: on-demand\ndifficulty: any\n---\nOnly ask questions.'
test('加载、筛选与只读名称索引', async () => {
  const dir = await fixture(valid)
  try { const registry = await loadSkills(dir); assert.equal(registry.skills.length, 1); assert.equal(registry.forPhase('chat', 'standard', 'on-demand')[0].name, 'test'); assert.equal(registry.load('test', 'chat', 'standard'), 'Only ask questions.'); assert.throws(() => registry.load('../test', 'chat', 'standard')); assert.throws(() => registry.load('test', 'reflection', 'standard')) } finally { await rm(dir, { recursive: true, force: true }) }
})
test('缺字段、重名字段、目录不符、非法阶段与复杂YAML拒绝', async () => {
  for (const body of [valid.replace('description: A test skill\n', ''), valid.replace('name: test', 'name: other'), valid.replace('phase: chat', 'phase: evil'), valid.replace('load: on-demand', 'load: always\nload: on-demand'), valid.replace('description: A test skill', 'description: |\n  multiline')]) {
    const dir = await fixture(body)
    try { await assert.rejects(loadSkills(dir)) } finally { await rm(dir, { recursive: true, force: true }) }
  }
})
test('缺目录、空目录和目录外符号链接拒绝', async () => {
  await assert.rejects(loadSkills('/nonexistent-lexiguide-skills'))
  const dir = await mkdtemp(join(tmpdir(), 'lexi-skills-'))
  try { await assert.rejects(loadSkills(dir)); await symlink(tmpdir(), join(dir, 'outside')); await assert.rejects(loadSkills(dir)) } finally { await rm(dir, { recursive: true, force: true }) }
})
