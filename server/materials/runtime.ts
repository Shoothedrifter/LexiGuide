import { randomBytes, randomUUID } from 'node:crypto'
import { mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { normalizeMaterialOrigin } from '../config.ts'
import type { ServerConfig } from '../config.ts'
import type { MaterialHttpOptions } from './http.ts'
import { parseFixture } from './parser.ts'
import type { MaterialParser } from './parser.ts'
import { MaterialService } from './service.ts'
import { parsePdf } from './pdf.ts'

const parseMaterial: MaterialParser = input => input.kind === 'pdf' ? parsePdf(input) : parseFixture(input)

async function loadKey(directory: string): Promise<Buffer> {
  const path = join(directory, '.visitor-key')
  try {
    const key = await readFile(path)
    if (key.length !== 32) throw new Error('材料访客签名密钥无效')
    return key
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  const key = randomBytes(32)
  const temporary = join(directory, `.key-${randomUUID()}`)
  try {
    await writeFile(temporary, key, { flag: 'wx', mode: 0o600 })
    await rename(temporary, path)
    return key
  } finally {
    await rm(temporary, { force: true })
  }
}

function contains(directory: string, path: string) {
  const rel = relative(directory, path)
  return rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

async function privateDirectory(dataDir: string, staticDir?: string) {
  const directory = join(await realpath(dataDir), 'materials')
  const roots = [resolve('public'), ...(staticDir ? [resolve(staticDir)] : [])]
  for (const root of roots) {
    const canonical = await realpath(root).catch(error => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return root
      throw error
    })
    if (contains(canonical, directory) || contains(directory, canonical)) throw new Error('材料目录必须位于静态文件目录之外')
  }
  // 禁止将材料子目录重定向到可能由别的服务直接提供的位置。
  await mkdir(directory, { recursive: true, mode: 0o700 })
  if (await realpath(directory) !== directory) throw new Error('材料目录不能使用符号链接')
  return directory
}

export async function createMaterialRuntime(
  config: ServerConfig,
  log: (value: unknown) => void,
  parser: MaterialParser = parseMaterial,
): Promise<MaterialHttpOptions | undefined> {
  if (!config.materialOrigin) return
  let origin: string
  try { origin = normalizeMaterialOrigin(config.materialOrigin) }
  catch { throw new Error('MATERIAL_ORIGIN 必须是 HTTPS 来源或本机回环 HTTP 来源') }
  if (config.mode === 'production' && origin.startsWith('http:') && !['localhost', '127.0.0.1', '::1'].includes(config.host)) {
    throw new Error('HTTP 材料服务只允许在回环地址监听')
  }
  const directory = await privateDirectory(config.dataDir, config.staticDir)
  const signingKey = await loadKey(directory)
  const service = new MaterialService({
    dataDir: resolve(directory, '..'),
    maxBytes: config.materialMaxBytes, retentionDays: config.materialRetentionDays, parser, log,
  })
  await service.initialize()
  return { service, signingKey, origin }
}
