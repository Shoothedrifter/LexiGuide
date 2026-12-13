import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import { ApiError } from '../../shared/contracts.ts'
import type { MaterialEvidence, MaterialSessionSource } from '../../shared/contracts.ts'
import type { MaterialPageStatus, MaterialSegment, MaterialStatus } from '../../shared/materials.ts'
import { isMaterialSessionSource } from '../session/material.ts'
import { MaterialStore, recordStatus } from './store.ts'
import type { MaterialRecord } from './store.ts'
import { MaterialParseError } from './parser.ts'
import type { MaterialParser, ParsedMaterialPage } from './parser.ts'
import { receiveUpload } from './upload.ts'

interface Options {
  dataDir: string
  maxBytes: number
  retentionDays: number
  parser: MaterialParser
  now?: () => number
  log?: (event: { event: string }) => void
}

const dayMs = 86400000
const notFound = () => new ApiError(404, 'NOT_FOUND', '材料不存在或不可访问')
const busy = () => new ApiError(429, 'RATE_LIMITED', '材料服务繁忙，请稍后重试')
const working = (record: MaterialRecord) => record.status === 'queued' || record.status === 'processing'
const pageStatuses = new Set<MaterialPageStatus>(['ready', 'needs_review', 'failed'])
const MAX_EVIDENCE_LENGTH = 1800

function resultStatus(pages: Pick<ParsedMaterialPage, 'pageNumber' | 'status'>[]): MaterialStatus {
  if (pages.length < 1 || pages.length > 10 || pages.some(({ pageNumber, status }, index) =>
    pageNumber !== index + 1 || !pageStatuses.has(status))) throw new Error('解析页索引无效')
  if (pages.some(page => page.status === 'ready')) return 'ready'
  if (pages.some(page => page.status === 'needs_review')) return 'needs_review'
  return 'failed'
}

export class MaterialService {
  private readonly store: MaterialStore
  private readonly now: () => number
  private readonly options: Options
  private active = new Map<string, { abort: AbortController; done: Promise<void> }>()
  private writes = Promise.resolve()
  private uploads = 0
  private stopping = false

  constructor(options: Options) {
    this.options = options
    this.store = new MaterialStore(options.dataDir)
    this.now = options.now ?? Date.now
  }

  async initialize() {
    await this.store.initialize()
    await this.cleanup()
    // processing 记录可能是进程退出前的未完成工作，沿用原文件和材料 ID。
    for (const record of this.store.all()) {
      if (record.status === 'processing') await this.store.update({ ...record, status: 'queued' })
    }
    this.pump()
  }

  private serialize<T>(action: () => Promise<T>): Promise<T> {
    const result = this.writes.then(action)
    this.writes = result.then(() => {}, () => {})
    return result
  }

  private expired(record: MaterialRecord) { return Date.parse(record.expiresAt) <= this.now() }

  private requireOwned(ownerId: string, id: string, includeDeleted = false) {
    const record = this.store.get(id)
    if (!record || record.ownerId !== ownerId || this.expired(record)
      || (!includeDeleted && record.status === 'deleted')) throw notFound()
    return record
  }

  async upload(ownerId: string, req: IncomingMessage, signal: AbortSignal) {
    if (this.stopping || this.uploads >= 4) throw busy()
    this.uploads++
    try {
      const received = await receiveUpload(req, this.store.incoming, this.options.maxBytes, signal)
      try {
        const record = await this.serialize(async () => {
          signal.throwIfAborted()
          if (this.stopping) throw busy()
          const previous = this.store.find(ownerId, received.requestId)
          if (previous) {
            if (previous.status === 'deleted' || this.expired(previous)) throw notFound()
            if (previous.kind !== received.kind || previous.hash !== received.hash) {
              throw new ApiError(409, 'IDEMPOTENCY_CONFLICT', '上传请求标识已用于其他材料')
            }
            return previous
          }
          const pending = this.store.all().filter(working)
          if (pending.length >= 32 || pending.filter(item => item.ownerId === ownerId).length >= 2) throw busy()
          const now = this.now()
          const created: MaterialRecord = {
            schemaVersion: 1, materialId: randomUUID(), ownerId, requestId: received.requestId,
            hash: received.hash, kind: received.kind, status: 'queued', revision: 1, pages: [],
            createdAt: new Date(now).toISOString(),
            expiresAt: new Date(now + this.options.retentionDays * dayMs).toISOString(),
          }
          await this.store.create(created, received.path)
          return created
        })
        this.pump()
        return recordStatus(record)
      } finally {
        await rm(received.path, { force: true })
      }
    } finally {
      this.uploads--
    }
  }

  async status(ownerId: string, id: string) { return recordStatus(this.requireOwned(ownerId, id)) }

  private requirePage(ownerId: string, id: string, revision: number, page: number) {
    const record = this.requireOwned(ownerId, id)
    const entry = record.pages[page - 1]
    if (record.revision !== revision || !entry) throw notFound()
    return entry
  }

  page(ownerId: string, id: string, revision: number, page: number) {
    return this.serialize(async () => {
      this.requirePage(ownerId, id, revision, page)
      return this.store.page(id, page)
    })
  }

  preview(ownerId: string, id: string, revision: number, page: number) {
    return this.serialize(async () => {
      if (!this.requirePage(ownerId, id, revision, page).hasPreview) throw notFound()
      return this.store.preview(id, page)
    })
  }

  sessionAvailable(ownerId: string, source: MaterialSessionSource) {
    const record = this.store.get(source.materialId)
    const page = record?.pages[source.pageNumber - 1]
    return !!record && record.ownerId === ownerId && record.revision === source.revision
      && record.status !== 'deleted' && !this.expired(record) && !!page && page.status !== 'failed'
  }

  withSessionAccess<T>(ownerId: string, source: MaterialSessionSource, action: () => Promise<T>) {
    return this.serialize(async () => {
      if (!this.sessionAvailable(ownerId, source)) throw notFound()
      return action()
    })
  }

  loadSessionEvidence(ownerId: string, source: MaterialSessionSource, ocrReviewed: boolean): Promise<MaterialEvidence> {
    if (!isMaterialSessionSource(source)) throw new ApiError(400, 'BAD_REQUEST', '请选择有效的材料段落')
    return this.withSessionAccess(ownerId, source, async () => {
      const page = await this.store.page(source.materialId, source.pageNumber)
      const find = (segmentId: string) => {
        const segment = page.segments.find(item => item.segmentId === segmentId)
        if (!segment || segment.quality !== 'ready' || segment.sourceMethod === 'fixture' || !segment.text.trim()) {
          throw new ApiError(400, 'BAD_REQUEST', '请选择已通过识别检查的段落')
        }
        if (segment.sourceMethod === 'ocr' && !ocrReviewed) {
          throw new ApiError(400, 'BAD_REQUEST', '请先对照原图确认识别文字')
        }
        return segment
      }
      const selections = source.segmentIds.map(find)
      const instruction = source.instructionSegmentId ? find(source.instructionSegmentId) : undefined
      const all = instruction ? [...selections, instruction] : selections
      if (selections.some((segment, index) => index > 0 && segment.order !== selections[index - 1].order + 1)) {
        throw new ApiError(400, 'BAD_REQUEST', '请选择同页相邻的段落')
      }
      if (all.reduce((length, segment) => length + segment.text.length, 0) > MAX_EVIDENCE_LENGTH) {
        throw new ApiError(400, 'BAD_REQUEST', '所选材料太长，请减少段落')
      }
      const evidence = ({ segmentId, order, text }: MaterialSegment) => ({
        citation: { materialId: source.materialId, revision: source.revision, pageNumber: source.pageNumber, segmentId, order },
        text,
      })
      return { source, passages: selections.map(evidence), ...(instruction ? { instruction: evidence(instruction) } : {}) }
    })
  }

  async delete(ownerId: string, id: string) {
    await this.serialize(async () => {
      const record = this.requireOwned(ownerId, id, true)
      if (record.status !== 'deleted') await this.store.update({ ...record, status: 'deleted', pages: [] })
      this.active.get(id)?.abort.abort()
      await this.store.removeSource(id)
      await this.store.removePages(id)
    })
  }

  cleanup() {
    return this.serialize(async () => {
      for (const record of this.store.all()) {
        const id = record.materialId
        if (this.expired(record)) {
          this.active.get(id)?.abort.abort()
          await this.store.purge(record)
        } else if (!working(record)) {
          await this.store.removeSource(id)
          if (record.status === 'deleted' || !record.pages.length) await this.store.removePages(id)
        }
      }
    })
  }

  private pump() {
    while (!this.stopping && this.active.size < 2) {
      const record = this.store.all().find(item =>
        item.status === 'queued' && !this.active.has(item.materialId) && !this.expired(item))
      if (!record) return
      const id = record.materialId
      const abort = new AbortController()
      const done = this.process(record, abort.signal).catch(() => {
        try { this.options.log?.({ event: 'material_processing_failed' }) }
        catch { /* 日志失败不能中断队列。 */ }
      }).finally(() => {
        this.active.delete(id)
        this.pump()
      })
      this.active.set(id, { abort, done })
    }
  }

  private publishPage(id: string, page: ParsedMaterialPage, pageCount: number, signal: AbortSignal) {
    return this.serialize(async () => {
      signal.throwIfAborted()
      const current = this.store.get(id)
      if (current?.status !== 'processing' || this.expired(current)) return
      if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 10
        || (current.pageCount !== undefined && current.pageCount !== pageCount)
        || !Number.isInteger(page.pageNumber) || page.pageNumber < 1 || page.pageNumber > pageCount
        || page.pageNumber > current.pages.length + 1 || !pageStatuses.has(page.status)) {
        throw new MaterialParseError('PARSE_FAILED')
      }
      // Restarted workers can report previous pages again. Their published revision is immutable.
      if (page.pageNumber <= current.pages.length) return
      const summary = await this.store.writePage(current, page)
      await this.store.update({ ...current, pageCount, pages: [...current.pages, summary] })
    })
  }

  private async process(record: MaterialRecord, signal: AbortSignal) {
    const id = record.materialId
    const started = await this.serialize(async () => {
      if (signal.aborted || this.store.get(id)?.status !== 'queued' || this.expired(record)) return false
      await this.store.update({ ...record, status: 'processing' })
      return true
    })
    if (!started) return
    let completed = false
    let errorCode: MaterialRecord['errorCode'] = 'PARSE_FAILED'
    try {
      const onPage = (page: ParsedMaterialPage, pageCount: number) => this.publishPage(id, page, pageCount, signal)
      const result = await this.options.parser({ path: this.store.source(id), kind: record.kind, signal, onPage })
      resultStatus(result.pages)
      for (const page of result.pages) await onPage(page, result.pages.length)
      completed = true
    } catch (error) {
      if (error instanceof MaterialParseError) errorCode = error.code
      // 文件识别失败可见于状态接口，只有进程中断的任务在重启后恢复。
    }
    await this.serialize(async () => {
      const current = this.store.get(id)
      if (signal.aborted || current?.status !== 'processing' || this.expired(current)) return
      const status = completed ? resultStatus(current.pages) : 'failed'
      await this.store.update({ ...current, status, ...(status === 'failed' ? { errorCode } : {}) })
      await this.store.removeSource(id)
    })
  }

  async close() {
    this.stopping = true
    const active = [...this.active.values()]
    for (const job of active) job.abort.abort()
    await Promise.all(active.map(job => job.done))
    await this.writes
  }
}
