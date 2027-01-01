// The closed exercise is deliberately the only source. No File, filename, URL or PDF bytes go to the API.
import { coverPhoto, photoDigest, prepareRedactedPhoto, type PhotoBox, type PhotoMasks } from './redact-photo'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?worker&url'

const approved = [
  'b7fcc521d3138d1653675d5906348c2777082fc843538638e341cf244e8bda0b',
  '0f28bd126251c4a96208bd4b562b7297c91c9c74806b2f6b96057eaca3764890',
]
export const fields = ['name', 'class', 'score'] as const
export type Field = typeof fields[number]
export type PageCheck = { masks: PhotoMasks; reviewed: boolean }
const boxes: Record<Field, PhotoBox> = {
  name: [0, 0, 320, 86], class: [320, 0, 250, 86], score: [570, 0, 230, 86],
}

export function toggleCover(check: PageCheck, field: Field): PageCheck {
  const masks = { ...check.masks }
  if (masks[field]) delete masks[field]
  else masks[field] = boxes[field]
  return { masks, reviewed: false }
}

export function paintPage(canvas: HTMLCanvasElement, source: HTMLCanvasElement, check: PageCheck) {
  canvas.width = source.width
  canvas.height = source.height
  coverPhoto(canvas.getContext('2d', { alpha: false })!, source, check.masks)
}

export function disposePages(pages: HTMLCanvasElement[]) {
  for (const page of pages) page.width = 0
}

export async function openPracticePdf(signal: AbortSignal) {
  const [{ getDocument, GlobalWorkerOptions, AnnotationMode }, { default: sample }] = await Promise.all([
    import('pdfjs-dist'), import('./pdf-exercise.json'),
  ])
  signal.throwIfAborted()
  GlobalWorkerOptions.workerSrc = workerUrl
  const bytes = Uint8Array.from(atob(sample.pdf), c => c.charCodeAt(0))
  if (bytes.length > 15 * 1024 * 1024) throw Error('PDF limit')
  const loading = getDocument({ data: bytes, useWorkerFetch: false, useWasm: false, disableFontFace: true,
    maxImageSize: 2048 * 2048, stopAtErrors: true, enableXfa: false })
  const pages: HTMLCanvasElement[] = []
  const abort = () => { void loading.destroy() }
  signal.addEventListener('abort', abort, { once: true })
  try {
    const pdf = await loading.promise
    if (pdf.numPages !== approved.length || pdf.numPages > 10) throw Error('Page limit')
    for (let n = 1; n <= pdf.numPages; n++) {
      signal.throwIfAborted()
      const page = await pdf.getPage(n)
      const viewport = page.getViewport({ scale: 1 })
      if (viewport.width !== 800 || viewport.height !== 420) throw Error('Unexpected geometry')
      const canvas = document.createElement('canvas')
      pages.push(canvas)
      canvas.width = viewport.width
      canvas.height = viewport.height
      // Do not construct annotation, form or text layers, even for local preview.
      await page.render({ canvas, viewport, annotationMode: AnnotationMode.DISABLE, background: '#fff' }).promise
      page.cleanup()
    }
    signal.throwIfAborted()
    return pages
  } catch (error) {
    disposePages(pages)
    throw error
  } finally {
    signal.removeEventListener('abort', abort)
    if (!signal.aborted) await loading.destroy()
  }
}

export async function reviewedPages(pages: HTMLCanvasElement[], checks: PageCheck[], signal: AbortSignal) {
  if (pages.length !== approved.length || checks.length !== pages.length ||
      !checks.every(c => c.reviewed && fields.every(f => c.masks[f]))) throw Error('Incomplete review')
  const output = []
  for (const [i, page] of pages.entries()) {
    signal.throwIfAborted()
    const blob = await prepareRedactedPhoto(page, checks[i].masks)
    if (await photoDigest(blob) !== approved[i]) throw Error('Unapproved pixels')
    const bytes = new Uint8Array(await blob.arrayBuffer())
    if (bytes.length > 48000) throw Error('Page limit')
    output.push({ page: i + 1, reviewed: true, blob: btoa(String.fromCharCode(...bytes)) })
  }
  signal.throwIfAborted()
  return output
}
