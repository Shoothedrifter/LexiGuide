import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { MaterialKind, MaterialPage, MaterialPageIndex, MaterialStatus, MaterialStatusResponse } from '../../shared/materials.ts'
import type { ParsedMaterialPage } from './parser.ts'

export interface MaterialRecord {
  schemaVersion: 1
  materialId: string
  ownerId: string
  requestId: string
  hash: string
  kind: MaterialKind
  status: MaterialStatus | 'deleted'
  revision: 1
  pageCount?: number
  pages: MaterialPageIndex[]
  createdAt: string
  expiresAt: string
  errorCode?: MaterialStatusResponse['errorCode']
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const digest = /^[a-f0-9]{64}$/
const statuses = ['queued', 'processing', 'ready', 'needs_review', 'failed', 'deleted']
const pageStatuses = ['ready', 'needs_review', 'failed']
const kinds = ['pdf', 'jpeg', 'png', 'text']

export function recordStatus(record: MaterialRecord): MaterialStatusResponse {
  const { materialId, kind, status, revision, pages, createdAt, expiresAt, errorCode } = record
  if (status === 'deleted') throw new Error('已撤销的材料不能发布')
  const pageCount = record.pageCount ?? (status === 'processing' || status === 'queued' ? null : pages.length)
  return { materialId, kind, status, revision, pages, pageCount, createdAt, expiresAt, ...(errorCode ? { errorCode } : {}) }
}

function readRecord(contents: string, id: string): MaterialRecord {
  const record = JSON.parse(contents) as MaterialRecord | null
  if (!record || record.schemaVersion !== 1 || record.materialId !== id || !uuid.test(record.ownerId)
    || !uuid.test(record.requestId) || !digest.test(record.hash) || !kinds.includes(record.kind)
    || !statuses.includes(record.status) || record.revision !== 1 || !Array.isArray(record.pages)
    || (record.pageCount !== undefined && (!Number.isInteger(record.pageCount)
      || record.pageCount < record.pages.length || record.pageCount > 10))
    || !Number.isFinite(Date.parse(record.createdAt)) || !(Date.parse(record.expiresAt) > Date.parse(record.createdAt))
    || record.pages.some((page, index) => !page || page.pageNumber !== index + 1
      || !pageStatuses.includes(page.status) || typeof page.hasPreview !== 'boolean'
      || (page.ocrIssue !== undefined && page.ocrIssue !== 'OCR_UNAVAILABLE' && page.ocrIssue !== 'OCR_FAILED'))) {
    throw new Error('材料记录格式无效')
  }
  return record
}

async function atomicWrite(directory: string, name: string, contents: string | Buffer) {
  const temporary = join(directory, `.write-${randomUUID()}`)
  try {
    await writeFile(temporary, contents, { flag: 'wx', mode: 0o600 })
    await rename(temporary, join(directory, name))
  } finally {
    await rm(temporary, { force: true })
  }
}

const atomicJson = (directory: string, name: string, record: unknown) => atomicWrite(directory, name, JSON.stringify(record))

/** 同一 DATA_DIR 只由一个 Node 进程写入，状态变更由服务层串行化。 */
export class MaterialStore {
  readonly incoming: string
  private readonly directory: string
  private records = new Map<string, MaterialRecord>()
  private receipts = new Map<string, MaterialRecord>()

  constructor(dataDir: string) {
    this.directory = join(dataDir, 'materials')
    this.incoming = join(this.directory, '.incoming')
  }

  private path(id: string) { return join(this.directory, id) }
  private receiptKey(ownerId: string, requestId: string) { return `${ownerId}:${requestId}` }

  private remember(record: MaterialRecord) {
    this.records.set(record.materialId, record)
    this.receipts.set(this.receiptKey(record.ownerId, record.requestId), record)
  }

  async initialize() {
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    // 上一进程未提交的上传从未对客户端确认，可以由客户端原样重试。
    await rm(this.incoming, { recursive: true, force: true })
    await mkdir(this.incoming, { mode: 0o700 })
    for (const entry of await readdir(this.directory, { withFileTypes: true })) {
      if (entry.name.startsWith('.create-')) {
        await rm(this.path(entry.name), { recursive: true, force: true })
      } else if (entry.isDirectory() && uuid.test(entry.name)) {
        const directory = this.path(entry.name)
        const record = readRecord(await readFile(join(directory, 'record.json'), 'utf8'), entry.name)
        if (this.find(record.ownerId, record.requestId)) throw new Error('材料上传回执冲突')
        this.remember(record)
        for (const name of await readdir(directory)) {
          if (name.startsWith('.write-')) await rm(join(directory, name), { force: true })
        }
      }
    }
  }

  all() { return [...this.records.values()] }
  get(id: string) { return this.records.get(id) }
  find(ownerId: string, requestId: string) { return this.receipts.get(this.receiptKey(ownerId, requestId)) }
  source(id: string) { return join(this.path(id), 'source') }

  async create(record: MaterialRecord, incomingPath: string) {
    const staging = this.path(`.create-${record.materialId}`)
    await mkdir(staging, { mode: 0o700 })
    try {
      await rename(incomingPath, join(staging, 'source'))
      await atomicJson(staging, 'record.json', record)
      await rename(staging, this.path(record.materialId))
      this.remember(record)
    } finally {
      await rm(staging, { recursive: true, force: true })
    }
  }

  async update(record: MaterialRecord) {
    await atomicJson(this.path(record.materialId), 'record.json', record)
    this.remember(record)
  }

  async writePage(record: MaterialRecord, input: ParsedMaterialPage): Promise<MaterialPageIndex> {
    const output = join(this.path(record.materialId), 'pages')
    await mkdir(output, { recursive: true, mode: 0o700 })
    const { pageNumber, status, segments, preview, ocrIssue } = input
    const summary = { pageNumber, status, hasPreview: preview !== undefined, ...(ocrIssue ? { ocrIssue } : {}) }
    const page: MaterialPage = { materialId: record.materialId, revision: record.revision, ...summary, segments }
    await atomicJson(output, `${pageNumber}.json`, page)
    if (preview) await atomicWrite(output, `${pageNumber}.png`, preview)
    else await rm(join(output, `${pageNumber}.png`), { force: true })
    return summary
  }

  async page(id: string, page: number): Promise<MaterialPage> {
    return JSON.parse(await readFile(join(this.path(id), 'pages', `${page}.json`), 'utf8')) as MaterialPage
  }

  preview(id: string, page: number) { return readFile(join(this.path(id), 'pages', `${page}.png`)) }
  removeSource(id: string) { return rm(this.source(id), { force: true }) }
  removePages(id: string) { return rm(join(this.path(id), 'pages'), { recursive: true, force: true }) }

  async purge(record: MaterialRecord) {
    await rm(this.path(record.materialId), { recursive: true, force: true })
    this.records.delete(record.materialId)
    this.receipts.delete(this.receiptKey(record.ownerId, record.requestId))
  }
}
