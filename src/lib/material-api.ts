import { clientHeaders } from '../../shared/client-headers.ts'
import type { MaterialPage, MaterialPageIndex, MaterialSegment, MaterialStatusResponse } from '../../shared/materials.ts'

const path = '/api/materials'
const pageStatuses = ['ready', 'needs_review', 'failed']
const uploadStatuses = ['queued', 'processing', ...pageStatuses]
const partialStatuses = ['queued', 'processing', 'failed']
const formatKinds = ['pdf', 'jpeg', 'png', 'text']
const messages: Partial<Record<number, string>> = {
  400: 'Choose a PDF, JPG, or PNG and try again.',
  403: 'The material reader is unavailable right now.',
  404: 'This material is unavailable or has expired.',
  409: 'This upload changed. Choose the file again to start a new upload.',
  413: 'The file is too large. Try a smaller file.',
  429: 'The reader is busy. Please try again in a moment.',
}

export class MaterialRequestError extends Error {
  readonly status: number
  readonly code?: string

  constructor(status: number, code?: string) {
    super(messages[status] ?? 'The material request failed. Please try again.')
    this.name = 'MaterialRequestError'
    this.status = status
    this.code = code
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function positiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function isPageIndex(value: unknown): value is MaterialPageIndex {
  return object(value) && positiveInt(value.pageNumber)
    && pageStatuses.includes(String(value.status)) && typeof value.hasPreview === 'boolean'
    && (value.ocrIssue === undefined || value.ocrIssue === 'OCR_UNAVAILABLE' || value.ocrIssue === 'OCR_FAILED')
}

function ratio(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= 1
}

function isNormalizedBox(value: unknown): boolean {
  if (!object(value)) return false
  const { x, y, width, height } = value
  // Ratios refer to the PNG preview. Allow a small rounding tolerance at its edges.
  return ratio(x) && ratio(y) && ratio(width) && ratio(height)
    && width > 0 && height > 0 && x + width <= 1.000001 && y + height <= 1.000001
}

function isSegment(value: unknown): value is MaterialSegment {
  return object(value) && typeof value.segmentId === 'string' && positiveInt(value.order)
    && typeof value.text === 'string' && typeof value.lang === 'string'
    && (value.markdown === undefined || typeof value.markdown === 'string')
    && ['fixture', 'text', 'pdf', 'ocr'].includes(String(value.sourceMethod))
    && ['ready', 'needs_review'].includes(String(value.quality))
    && (value.boxes === undefined || Array.isArray(value.boxes) && value.boxes.every(isNormalizedBox))
}

function isStatus(value: unknown): value is MaterialStatusResponse {
  if (!object(value) || !Array.isArray(value.pages)
    || !value.pages.every((page: unknown, index) => isPageIndex(page) && page.pageNumber === index + 1)) return false
  const { pageCount, pages, status } = value
  return typeof value.materialId === 'string' && positiveInt(value.revision)
    && uploadStatuses.includes(String(value.status)) && formatKinds.includes(String(value.kind))
    && (pageCount === null || typeof pageCount === 'number' && Number.isSafeInteger(pageCount)
      && (partialStatuses.includes(String(status)) ? pageCount >= pages.length : pageCount === pages.length))
    && typeof value.createdAt === 'string' && typeof value.expiresAt === 'string'
}

function isPage(value: unknown): value is MaterialPage {
  return object(value) && typeof value.materialId === 'string' && positiveInt(value.revision)
    && Array.isArray(value.segments) && value.segments.every(isSegment) && isPageIndex(value)
}

function materialPath(id: string) {
  return `${path}/${encodeURIComponent(id)}`
}

function pagePath(id: string, revision: number, page: number) {
  return `${materialPath(id)}/revisions/${revision}/pages/${page}`
}

export function createMaterialApi(send: typeof fetch = globalThis.fetch.bind(globalThis)) {
  async function request(url: string, method: 'GET' | 'POST' | 'DELETE', signal?: AbortSignal, body?: FormData) {
    const timeout = AbortSignal.timeout(45000)
    const response = await send(url, {
      method, body, headers: clientHeaders(), credentials: 'same-origin', cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    })
    if (!response.ok) {
      const detail: unknown = await response.json().catch(() => null)
      const code = object(detail) && object(detail.error) && typeof detail.error.code === 'string' ? detail.error.code : undefined
      throw new MaterialRequestError(response.status, code)
    }
    return response
  }

  async function statusBody(response: Response, id?: string): Promise<MaterialStatusResponse> {
    const value: unknown = await response.json()
    if (!isStatus(value) || (id !== undefined && value.materialId !== id)) throw new Error('Invalid material status.')
    return value
  }

  return {
    async upload(file: File, requestId: string, signal?: AbortSignal) {
      await request(`${path}/access`, 'POST', signal)
      const body = new FormData()
      body.set('requestId', requestId)
      body.set('file', file)
      return statusBody(await request(path, 'POST', signal, body))
    },
    async status(id: string, signal?: AbortSignal) {
      return statusBody(await request(materialPath(id), 'GET', signal), id)
    },
    async page(id: string, revision: number, page: number, signal?: AbortSignal): Promise<MaterialPage> {
      const response = await request(pagePath(id, revision, page), 'GET', signal)
      const value: unknown = await response.json()
      if (!isPage(value) || value.materialId !== id || value.revision !== revision || value.pageNumber !== page) {
        throw new Error('Invalid material page.')
      }
      return value
    },
    async preview(id: string, revision: number, page: number, signal?: AbortSignal) {
      const response = await request(`${pagePath(id, revision, page)}/preview`, 'GET', signal)
      const blob = await response.blob()
      if (blob.type !== 'image/png' || blob.size === 0) throw new Error('Invalid material preview.')
      return blob
    },
    async remove(id: string, signal?: AbortSignal) {
      await request(materialPath(id), 'DELETE', signal)
    },
  }
}

export const materialApi = createMaterialApi()
