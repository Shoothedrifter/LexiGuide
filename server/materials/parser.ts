import type { MaterialErrorCode, MaterialKind, MaterialPageIndex, MaterialSegment } from '../../shared/materials.ts'

export interface ParsedMaterialPage extends Omit<MaterialPageIndex, 'hasPreview'> {
  segments: MaterialSegment[]
  preview?: Buffer
}

export type MaterialParser = (input: {
  path: string
  kind: MaterialKind
  signal: AbortSignal
  onPage?: (page: ParsedMaterialPage, pageCount: number) => Promise<void>
}) => Promise<{ pages: ParsedMaterialPage[] }>

export class MaterialParseError extends Error {
  readonly code: MaterialErrorCode
  constructor(code: MaterialErrorCode) {
    super(code)
    this.code = code
  }
}

export type MaterialWorkerMessage =
  | { type: 'page'; page: ParsedMaterialPage; pageCount: number }
  | { type: 'complete' }
  | { type: 'failed'; code: MaterialErrorCode }

const placeholderPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAEAAAAAwCAIAAAAuKetIAAAAcUlEQVR4nO3TsQ2AMAwEwEzPCGzAZlQ0jBAWSIOixLZ0ry9d+Ipv9/OWbgv/ACD6A4A/131LAAAAAAAAtgGO85psMGBFAAAqAYx4EACASgAjHgQAoBLAiAcBAKgEmBlrCsCKAAAAAABkBSQsQHQBovsBcQyjCJ3hczYAAAAASUVORK5CYII=',
  'base64',
)

/** 第一批只验证材料生命周期。这个页面随每次上传返回，界面可用 sourceMethod 识别它。 */
export const parseFixture: MaterialParser = async ({ signal }) => {
  signal.throwIfAborted()
  return { pages: [{
    pageNumber: 1,
    status: 'ready',
    preview: placeholderPng,
    segments: [{
      segmentId: 'p1-s1', order: 1, lang: 'en',
      sourceMethod: 'fixture', quality: 'ready',
      text: 'Sample material for upload testing. This text was not extracted from your file.',
    }],
  }] }
}
