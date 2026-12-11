import { readdir, readFile, lstat, realpath } from 'node:fs/promises'
import { join, relative, isAbsolute } from 'node:path'
import type { Difficulty } from '../../shared/contracts.ts'
export interface Skill { name: string; description: string; phase: 'goal'|'chat'|'reflection'|'all'; load: 'always'|'on-demand'; difficulty: Difficulty|'any'; body: string }
export interface SkillRegistry {
  skills: readonly Skill[]
  forPhase(phase: string, difficulty: string, load: Skill['load']): Skill[]
  load(name: string, phase: string, difficulty: string): string
}
const fields = ['name', 'description', 'phase', 'load', 'difficulty']
function parseSkill(text: string, directoryName: string): Skill {
  const match = text.replace(/^\uFEFF/, '').match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/)
  if (!match) throw new Error(`技能 ${directoryName} 缺少 frontmatter`)
  const meta: Record<string, string> = {}
  for (const line of match[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue
    const pair = line.match(/^([a-z]+):\s*(.*?)\s*$/)
    if (!pair || !fields.includes(pair[1]) || pair[1] in meta) throw new Error(`技能 ${directoryName} 字段非法或重复`)
    const raw = pair[2].replace(/\s+#.*$/, '').trim()
    if (!raw || /^[>|\[\]{&*!]/.test(raw)) throw new Error(`技能 ${directoryName} 仅支持单行标量`)
    meta[pair[1]] = raw.replace(/^(['"])(.*)\1$/, '$2')
  }
  if (fields.some((field) => !meta[field]) || meta.name !== directoryName || !/^[a-z][a-z0-9-]*$/.test(meta.name)
    || !['goal', 'chat', 'reflection', 'all'].includes(meta.phase) || !['always', 'on-demand'].includes(meta.load)
    || !['any', 'standard', 'harder', 'simpler'].includes(meta.difficulty) || !match[2].trim()) throw new Error(`技能 ${directoryName} 配置非法或缺字段`)
  return { ...meta, body: match[2].trim() } as unknown as Skill
}
export async function loadSkills(dir: string): Promise<SkillRegistry> {
  const root = await realpath(dir)
  const entries = await readdir(root, { withFileTypes: true })
  const skills: Skill[] = []
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isSymbolicLink()) throw new Error(`技能目录不接受符号链接：${entry.name}`)
    if (!entry.isDirectory()) continue
    const file = join(root, entry.name, 'SKILL.md')
    if ((await lstat(file)).isSymbolicLink()) throw new Error(`技能文件不接受符号链接：${entry.name}`)
    const resolved = await realpath(file)
    const rel = relative(root, resolved)
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Error('技能路径越界')
    const skill = parseSkill(await readFile(file, 'utf8'), entry.name)
    if (skills.some((other) => other.name === skill.name)) throw new Error(`重复技能：${skill.name}`)
    skills.push(skill)
  }
  if (!skills.length) throw new Error('技能目录为空')
  const forPhase = (phase: string, difficulty: string, load: Skill['load']) => skills.filter((skill) => (skill.phase === 'all' || skill.phase === phase) && (skill.difficulty === 'any' || skill.difficulty === difficulty) && skill.load === load)
  return {
    skills, forPhase,
    load(name, phase, difficulty) {
      const skill = forPhase(phase, difficulty, 'on-demand').find((candidate) => candidate.name === name)
      if (!skill) throw new Error('技能不存在或当前阶段/难度不允许加载')
      return skill.body
    },
  }
}
