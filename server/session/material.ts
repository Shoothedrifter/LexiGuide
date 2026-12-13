import type { MaterialCitation, MaterialEvidence, MaterialSessionSource } from '../../shared/contracts.ts'

export const MATERIAL_TASK_ID = 'material-reading'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const segmentId = /^[a-zA-Z0-9_-]{1,80}$/

export function isMaterialSessionSource(value: unknown): value is MaterialSessionSource {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const { kind, materialId, revision, pageNumber, segmentIds, instructionSegmentId } = value as Record<string, unknown>
  return Object.keys(value).every(key => ['kind', 'materialId', 'revision', 'pageNumber', 'segmentIds', 'instructionSegmentId'].includes(key))
    && kind === 'material' && typeof materialId === 'string' && uuid.test(materialId)
    && Number.isSafeInteger(revision) && Number(revision) > 0
    && Number.isSafeInteger(pageNumber) && Number(pageNumber) > 0 && Number(pageNumber) <= 10
    && Array.isArray(segmentIds) && segmentIds.length >= 1 && segmentIds.length <= 3
    && segmentIds.every(id => typeof id === 'string' && segmentId.test(id)) && new Set(segmentIds).size === segmentIds.length
    && (instructionSegmentId === undefined || (typeof instructionSegmentId === 'string'
      && segmentId.test(instructionSegmentId) && !segmentIds.includes(instructionSegmentId)))
}

export function materialCitations(evidence: MaterialEvidence | undefined): MaterialCitation[] | undefined {
  if (!evidence) return undefined
  return [...evidence.passages.map(({ citation }) => citation), ...(evidence.instruction ? [evidence.instruction.citation] : [])]
}
