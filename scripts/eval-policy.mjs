import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
async function collect(directory, extension) {
  let entries
  try { entries = await readdir(directory, { withFileTypes: true }) }
  catch (error) { if (error.code === 'ENOENT') return []; throw error }
  const files = []
  for (const item of entries) {
    if (item.isSymbolicLink()) throw new Error('评测源码树不能含符号链接')
    const path = join(directory, item.name)
    if (item.isDirectory() && item.name !== '__pycache__') files.push(...await collect(path, extension))
    else if (item.isFile() && item.name.endsWith(extension)) files.push(path)
  }
  return files
}
export async function filesFingerprint(root, files) {
  const digest = createHash('sha256')
  for (const path of [...files].sort()) digest.update(relative(root, path).split('\\').join('/') + '\0').update(await readFile(path)).update('\0')
  return digest.digest('hex')
}
/** Same path/NUL/content/NUL algorithm as the Python evaluation scripts. */
export async function sourceFingerprint(root = ROOT) {
  const lists = await Promise.all([collect(join(root, 'backend/lexiguide'), '.py'),
    collect(join(root, 'skills'), '.md'), collect(join(root, 'prompts'), '.md')])
  return filesFingerprint(root, [...lists.flat(), join(root, 'uv.lock')])
}
export async function harnessFingerprint(root = ROOT) {
  const files = (await readdir(join(root, 'scripts'))).filter(name => /^eval[-_].*\.(?:mjs|py)$/.test(name))
  return filesFingerprint(root, files.map(name => join(root, 'scripts', name)))
}
