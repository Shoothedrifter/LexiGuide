import { spawn } from 'node:child_process'
import type { MaterialSegment } from '../../shared/materials.ts'
import { MaterialParseError } from './parser.ts'
import type { ParsedMaterialPage } from './parser.ts'

type Box = NonNullable<MaterialSegment['boxes']>[number]
type OcrPage = Pick<ParsedMaterialPage, 'status' | 'segments'>

interface Word {
  text: string
  confidence: number
  lineId: string
  box?: Box
}

interface OcrOptions {
  signal?: AbortSignal
  executable?: string
}

const maxOutputBytes = 2 * 1024 * 1024
const maxWords = 6000
const maxCharacters = 24000
const maxPassageLength = 1200
const ocrDeadlineMs = 12000
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const header = 'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext'
const criticalWord = /^(?:no|not|never|none|nothing|neither|nor|cannot|without|mustn't|zero|one|two|three|four|five|six|seven|eight|nine|ten|once|twice|kg|mg|g|km|cm|mm|m|ml|cl|l|s|sec|min|hr|hours?|seconds?|minutes?|degrees?|°[cf]|%)$/i

function needsChecking({ text, confidence, box }: Word) {
  const normalized = text.replaceAll('’', "'").replace(/^[^\p{L}\p{Nd}%°]+|[^\p{L}\p{Nd}%°]+$/gu, '')
  const critical = /\p{Nd}/u.test(normalized) || criticalWord.test(normalized) || /n't$/i.test(normalized)
  return !box || confidence < (critical ? 90 : 70)
}

function wordBox(left: number, top: number, width: number, height: number, imageWidth: number, imageHeight: number): Box | undefined {
  const x = Math.max(left, 0)
  const y = Math.max(top, 0)
  const right = Math.min(left + width, imageWidth)
  const bottom = Math.min(top + height, imageHeight)
  if (![left, top, width, height].every(Number.isFinite) || !(right > x && bottom > y)) return
  return { x: x / imageWidth, y: y / imageHeight, width: (right - x) / imageWidth, height: (bottom - y) / imageHeight }
}

function enclosingBox(first: Box, second: Box): Box {
  const x = Math.min(first.x, second.x)
  const y = Math.min(first.y, second.y)
  const right = Math.max(first.x + first.width, second.x + second.width)
  const bottom = Math.max(first.y + first.height, second.y + second.height)
  return { x, y, width: right - x, height: bottom - y }
}

function buildPassages(words: Word[]) {
  const passages: Word[][] = []
  let current: Word[] = []
  let length = 0
  for (const word of words) {
    if (length >= maxPassageLength && word.lineId !== current.at(-1)?.lineId) {
      passages.push(current)
      current = []
      length = 0
    }
    current.push(word)
    length += word.text.length + 1
  }
  if (current.length) passages.push(current)
  return passages
}

function makeSegment(words: Word[], pageNumber: number, order: number, incomplete: boolean): MaterialSegment {
  const boxes = new Map<string, Box>()
  for (const { box, lineId } of words) {
    if (!box) continue
    const existing = boxes.get(lineId)
    boxes.set(lineId, existing ? enclosingBox(existing, box) : box)
  }
  const confidence = words.reduce((sum, word) => sum + word.confidence, 0) / words.length
  return {
    segmentId: `p${pageNumber}-s${order}`, order,
    text: words.map(({ text }) => text).join(' '), lang: 'en', sourceMethod: 'ocr',
    quality: incomplete || confidence < 85 || words.some(needsChecking) ? 'needs_review' : 'ready',
    boxes: [...boxes.values()],
  }
}

/** Tesseract's level-5 rows carry the words, confidence, and source coordinates. */
export function parseOcrTsv(tsv: string, pageNumber: number, width: number, height: number): OcrPage {
  const [columns, ...rows] = tsv.split(/\r?\n/)
  if (columns.trimEnd() !== header || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || !(width > 0 && height > 0)) {
    throw new MaterialParseError('OCR_FAILED')
  }
  const paragraphs = new Map<string, Word[]>()
  let wordCount = 0
  let characterCount = 0
  let incomplete = false
  for (const row of rows) {
    if (!row.startsWith('5\t')) continue
    const [, page, block, paragraph, line, , left, top, wordWidth, wordHeight, rawConfidence, ...rawText] = row.split('\t')
    const text = rawText.join(' ').trim().replace(/\s+/gu, ' ')
    if (!text) continue
    characterCount += text.length + 1
    if (++wordCount > maxWords || characterCount > maxCharacters) {
      incomplete = true
      break
    }
    const paragraphId = `${page}:${block}:${paragraph}`
    const score = Number(rawConfidence)
    const confidence = Number.isFinite(score) && score >= 0 && score <= 100 ? score : 0
    const box = wordBox(Number(left), Number(top), Number(wordWidth), Number(wordHeight), width, height)
    const words = paragraphs.get(paragraphId) ?? []
    words.push({ text, confidence, box, lineId: line })
    paragraphs.set(paragraphId, words)
  }
  const segments = [...paragraphs.values()].flatMap(buildPassages)
    .map((words, index) => makeSegment(words, pageNumber, index + 1, incomplete))
  const status = segments.length && segments.every(segment => segment.quality === 'ready') ? 'ready' : 'needs_review'
  return { segments, status }
}

function runTesseract(preview: Buffer, mode: 3 | 11, timeout: number, { executable = 'tesseract', signal }: OcrOptions): Promise<string> {
  signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ['stdin', 'stdout', '--oem', '1', '--psm', String(mode), '-l', 'eng', 'tsv'], {
      stdio: ['pipe', 'pipe', 'ignore'],
      env: { PATH: process.env.PATH, TESSDATA_PREFIX: process.env.TESSDATA_PREFIX, OMP_THREAD_LIMIT: '1' },
      windowsHide: true,
    })
    let failure: unknown
    let outputBytes = 0
    const chunks: Buffer[] = []
    const terminate = (error: unknown) => {
      failure ??= error
      child.kill('SIGKILL')
    }
    const abort = () => terminate(signal?.reason)
    const timer = setTimeout(() => terminate(new MaterialParseError('OCR_FAILED')), timeout)
    timer.unref()
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    child.stdout.on('data', (chunk: Buffer) => {
      outputBytes += chunk.length
      if (outputBytes > maxOutputBytes) terminate(new MaterialParseError('OCR_FAILED'))
      else chunks.push(chunk)
    })
    child.stdin.on('error', () => {
      // An early exit may close stdin before the PNG is written. Report the process outcome below.
    })
    child.once('error', (error: NodeJS.ErrnoException) => {
      failure ??= new MaterialParseError(['ENOENT', 'EACCES', 'EPERM'].includes(error.code ?? '') ? 'OCR_UNAVAILABLE' : 'OCR_FAILED')
    })
    child.once('close', code => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      if (failure) reject(failure)
      else if (code !== 0) reject(new MaterialParseError('OCR_FAILED'))
      else resolve(Buffer.concat(chunks).toString('utf8'))
    })
    child.stdin.end(preview)
  })
}

function wordCount(page: OcrPage) {
  return page.segments.reduce((count, segment) => count + segment.text.split(' ').length, 0)
}

export async function recognizePage(preview: Buffer, pageNumber: number, options: OcrOptions = {}): Promise<OcrPage> {
  if (preview.length < 24 || !preview.subarray(0, 8).equals(pngSignature) || preview.toString('ascii', 12, 16) !== 'IHDR') {
    throw new MaterialParseError('OCR_FAILED')
  }
  const width = preview.readUInt32BE(16)
  const height = preview.readUInt32BE(20)
  if (!width || !height) throw new MaterialParseError('OCR_FAILED')
  const deadline = performance.now() + ocrDeadlineMs
  const primary = parseOcrTsv(await runTesseract(preview, 3, ocrDeadlineMs, options), pageNumber, width, height)
  const recognized = wordCount(primary)
  const remaining = Math.floor(deadline - performance.now())
  // A normal page pass can miss damaged body text even when a header was recognized confidently.
  if (recognized >= 5 || remaining < 250) return primary
  try {
    const sparse = parseOcrTsv(await runTesseract(preview, 11, remaining, options), pageNumber, width, height)
    if (wordCount(sparse) <= recognized) return primary
    return {
      status: 'needs_review',
      segments: sparse.segments.map(segment => ({ ...segment, quality: 'needs_review' })),
    }
  } catch (error) {
    options.signal?.throwIfAborted()
    if (!(error instanceof MaterialParseError)) throw error
    return primary
  }
}
