export type MaterialKind = 'pdf' | 'jpeg' | 'png' | 'text'
export type MaterialPageStatus = 'ready' | 'needs_review' | 'failed'
export type MaterialStatus = 'queued' | 'processing' | MaterialPageStatus
export type MaterialOcrIssue = 'OCR_UNAVAILABLE' | 'OCR_FAILED'
export type MaterialErrorCode = 'PARSE_FAILED' | 'PDF_INVALID' | 'PDF_PASSWORD_REQUIRED' | 'PDF_PAGE_LIMIT'
  | 'PDF_PREVIEW_LIMIT' | 'PDF_TIMEOUT' | 'IMAGE_INVALID' | 'IMAGE_TOO_LARGE' | MaterialOcrIssue

export interface MaterialSegment {
  segmentId: string
  order: number
  text: string
  markdown?: string
  lang: string
  sourceMethod: 'fixture' | 'text' | 'pdf' | 'ocr'
  quality: 'ready' | 'needs_review'
  boxes?: Array<{ x: number; y: number; width: number; height: number }>
}

export interface MaterialPageIndex {
  pageNumber: number
  status: MaterialPageStatus
  hasPreview: boolean
  ocrIssue?: MaterialOcrIssue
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
  errorCode?: MaterialErrorCode
}
