export type MaterialKind = 'pdf' | 'jpeg' | 'png' | 'text'
export type MaterialPageStatus = 'ready' | 'needs_review' | 'failed'
export type MaterialStatus = 'queued' | 'processing' | MaterialPageStatus

export interface MaterialSegment {
  segmentId: string
  order: number
  text: string
  lang: string
  sourceMethod: 'fixture' | 'text' | 'pdf' | 'ocr'
  quality: 'ready' | 'needs_review'
  boxes?: Array<{ x: number; y: number; width: number; height: number }>
}

export interface MaterialPageIndex {
  pageNumber: number
  status: MaterialPageStatus
  hasPreview: boolean
}

export interface MaterialPage extends MaterialPageIndex {
  materialId: string
  revision: number
  segments: MaterialSegment[]
}

export interface MaterialStatusResponse {
  materialId: string
  kind: MaterialKind
  status: MaterialStatus
  revision: number
  pageCount: number | null
  pages: MaterialPageIndex[]
  createdAt: string
  expiresAt: string
  errorCode?: 'PARSE_FAILED'
}
