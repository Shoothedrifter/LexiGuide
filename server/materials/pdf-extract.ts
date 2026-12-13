import { readFile } from 'node:fs/promises'
import { dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCanvas } from '@napi-rs/canvas'
import { AnnotationMode, OPS, VerbosityLevel, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFPageProxy, TextContent, TextItem } from 'pdfjs-dist/types/src/display/api.js'
import type { MaterialSegment } from '../../shared/materials.ts'
import { MaterialParseError } from './parser.ts'
import type { ParsedMaterialPage } from './parser.ts'
import { recognizeRaster } from './raster.ts'

const packageRoot = dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/package.json')))
const assets = (folder: string) => join(packageRoot, folder) + sep
const maxPages = 10
const maxPageChars = 24000
const maxTextItems = 6000
const maxPreviewDimension = 1400
const maxPreviewTotal = 24 * 1024 * 1024

interface Line { text: string; x: number; y: number; height: number; end: number }

async function readText(page: PDFPageProxy) {
  const reader = page.streamTextContent({ includeMarkedContent: false }).getReader()
  const items: TextItem[] = []
  let characters = 0
  let lang: string | null = null
  let exceeded = false
  try {
    for (;;) {
      const result = await reader.read()
      if (result.done) break
      const content = result.value as TextContent
      lang ??= content.lang
      for (const item of content.items) {
        if (!('str' in item)) continue
        characters += item.str.length
        if (characters > maxPageChars || items.length >= maxTextItems) {
          exceeded = true
          break
        }
        items.push(item)
      }
      if (exceeded) {
        await reader.cancel()
        break
      }
    }
  } finally {
    reader.releaseLock()
  }
  return { items, lang, exceeded }
}

function collectLines(items: TextItem[]) {
  const lines: Line[] = []
  let current: Line | undefined
  let uncertain = false
  const finish = () => {
    if (current?.text.trim()) lines.push({ ...current, text: current.text.trim() })
    current = undefined
  }
  for (const item of items) {
    const [a, b, c, d, x, y] = item.transform as number[]
    const height = Math.max(item.height || Math.hypot(c, d), 1)
    if (item.str.trim() && (item.dir !== 'ltr' || Math.abs(b) > Math.abs(a) * 0.2 || item.str.includes('\ufffd'))) {
      uncertain = true
    }
    if (item.str) {
      if (current && Math.abs(y - current.y) > Math.max(height, current.height) * 0.4) finish()
      if (!current) {
        current = { text: item.str, x, y, height, end: x + item.width }
      } else {
        const gap = x - current.end
        if (item.str.trim() && (gap > height * 4 || x < current.x - height)) uncertain = true
        const needsSpace = gap > height * 0.18 && !/\s$/.test(current.text) && !/^\s/.test(item.str)
        current.text += (needsSpace ? ' ' : '') + item.str
        current.end = Math.max(current.end, x + item.width)
        current.height = Math.max(current.height, height)
      }
    }
    if (item.hasEOL) finish()
  }
  finish()
  return { lines, uncertain }
}

function buildSegments(lines: Line[], page: number, lang: string | null, uncertain: boolean) {
  const paragraphs: string[] = []
  let text = ''
  let previous: Line | undefined
  for (const line of lines) {
    if (previous) {
      const height = Math.max(previous.height, line.height)
      const gap = previous.y - line.y
      if (gap < -height * 0.6 || (Math.abs(gap) < height * 0.4 && Math.abs(line.x - previous.x) > height * 4)) {
        uncertain = true
      }
      if (gap > height * 1.6 || Math.abs(line.x - previous.x) > height * 2.7 || text.length >= 1200) {
        if (text) paragraphs.push(text)
        text = ''
      }
    }
    const separator = !text || (/\p{L}-$/u.test(text) && /^\p{L}/u.test(line.text)) ? '' : ' '
    text += separator + line.text
    previous = line
  }
  if (text) paragraphs.push(text)
  // PDF /Lang is input data. Only expose a short, valid HTML language tag.
  const language = lang && /^[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,3}$/i.test(lang) ? lang : 'en'
  const segments: MaterialSegment[] = paragraphs.map((paragraph, index) => ({
    segmentId: `p${page}-s${index + 1}`, order: index + 1, text: paragraph, lang: language,
    sourceMethod: 'pdf', quality: uncertain ? 'needs_review' : 'ready',
  }))
  return { segments, status: uncertain || !segments.length ? 'needs_review' as const : 'ready' as const }
}

async function needsOcr(page: PDFPageProxy, segments: MaterialSegment[]) {
  const text = segments.map(segment => segment.text).join(' ')
  const useful = text.match(/[\p{L}\p{N}]/gu)?.length ?? 0
  if (!useful || (text.match(/\ufffd/g)?.length ?? 0) * 3 > useful) return true
  if (useful > 32) return false
  // A small selectable heading or page number can sit over an otherwise scanned page.
  const operators = await page.getOperatorList()
  return operators.fnArray.some(operation => operation === OPS.paintImageXObject
    || operation === OPS.paintInlineImageXObject || operation === OPS.paintImageXObjectRepeat)
}

async function render(page: PDFPageProxy, forOcr: boolean) {
  const size = page.getViewport({ scale: 1 })
  if (!Number.isFinite(size.width) || !Number.isFinite(size.height) || size.width <= 0 || size.height <= 0) {
    throw new MaterialParseError('PDF_INVALID')
  }
  const scale = Math.min(forOcr ? 3 : 2, (forOcr ? 1800 : maxPreviewDimension) / Math.max(size.width, size.height))
  const viewport = page.getViewport({ scale })
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
  await page.render({
    canvas: canvas as unknown as HTMLCanvasElement, viewport,
    annotationMode: AnnotationMode.DISABLE, background: '#ffffff',
  }).promise
  return canvas.toBuffer('image/png')
}

export async function extractPdf(
  path: string, executable: string, onPage: (page: ParsedMaterialPage, pageCount: number) => Promise<void>,
) {
  const task = getDocument({
    data: new Uint8Array(await readFile(path)),
    cMapUrl: assets('cmaps'), iccUrl: assets('iccs'), standardFontDataUrl: assets('standard_fonts'), wasmUrl: assets('wasm'),
    useWorkerFetch: false, useSystemFonts: false, enableXfa: false, stopAtErrors: true,
    maxImageSize: 6000000, canvasMaxAreaInBytes: 24 * 1024 * 1024, verbosity: VerbosityLevel.ERRORS,
  })
  try {
    const pdf = await task.promise
    if (pdf.numPages > maxPages) throw new MaterialParseError('PDF_PAGE_LIMIT')
    if (!pdf.numPages) throw new MaterialParseError('PDF_INVALID')
    let previewBytes = 0
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber)
      const { items, lang, exceeded } = await readText(page)
      const { lines, uncertain } = collectLines(items)
      const { status, segments } = buildSegments(lines, pageNumber, lang, uncertain || exceeded)
      const useOcr = await needsOcr(page, segments)
      const preview = await render(page, useOcr)
      previewBytes += preview.length
      if (previewBytes > maxPreviewTotal) throw new MaterialParseError('PDF_PREVIEW_LIMIT')
      const parsed = useOcr
        ? await recognizeRaster(preview, pageNumber, executable)
        : { pageNumber, status, segments, preview }
      page.cleanup()
      await onPage(parsed, pdf.numPages)
    }
  } catch (error) {
    if (error instanceof MaterialParseError) throw error
    if (error instanceof Error && error.name === 'PasswordException') throw new MaterialParseError('PDF_PASSWORD_REQUIRED')
    throw new MaterialParseError('PDF_INVALID')
  } finally {
    await task.destroy()
  }
}
