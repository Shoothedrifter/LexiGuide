import type { StoragePort } from './pending-request.ts'

export const READER_POSITION_KEY = 'lexiguide.readerPosition'
export const MATERIAL_SPEECH_LIMIT = 500
export type ReaderStorage = StoragePort

export interface ReaderPosition {
  materialId: string
  revision: number
  pageNumber: number
  segmentId?: string
  sentenceIndex?: number
}

const materialIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const segmentIdPattern = /^[a-zA-Z0-9_-]{1,100}$/

function validInteger(value: unknown, minimum: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum
}

function parsePosition(value: unknown): ReaderPosition | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { materialId, revision, pageNumber, segmentId, sentenceIndex } = value as Record<string, unknown>
  if (typeof materialId !== 'string' || !materialIdPattern.test(materialId)
    || !validInteger(revision, 1) || !validInteger(pageNumber, 1)) return null
  const position: ReaderPosition = { materialId, revision, pageNumber }
  if (typeof segmentId === 'string' && segmentIdPattern.test(segmentId)) {
    position.segmentId = segmentId
    if (validInteger(sentenceIndex, 0)) position.sentenceIndex = sentenceIndex
  }
  return position
}

export function loadReaderPosition(storage: ReaderStorage): ReaderPosition | null {
  try {
    const raw = storage.getItem(READER_POSITION_KEY)
    return raw ? parsePosition(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

export function saveReaderPosition(storage: ReaderStorage, value: ReaderPosition): boolean {
  const position = parsePosition(value)
  if (!position) return false
  try {
    // Store the validated coordinates only. An enriched page object may contain private source text.
    storage.setItem(READER_POSITION_KEY, JSON.stringify(position))
    return true
  } catch {
    return false
  }
}

export function clearReaderPosition(storage: ReaderStorage): boolean {
  try {
    storage.removeItem(READER_POSITION_KEY)
    return true
  } catch {
    return false
  }
}

const englishTitle = /\b(?:mr|mrs|ms|dr|prof|rev|hon)\.$/i

export function splitSentences(text: string, lang = 'en'): string[] {
  const written = text.trim()
  if (!written) return []
  let parts: string[]
  try {
    const segmenter = new Intl.Segmenter(lang, { granularity: 'sentence' })
    parts = Array.from(segmenter.segment(written), ({ segment }) => segment)
  } catch {
    parts = written.split(/(?<=[.!?])(?=\s)|(?<=[。！？])/u)
  }
  const sentences: string[] = []
  for (const part of parts) {
    const previous = sentences.at(-1)
    if (previous && englishTitle.test(previous.trimEnd())) sentences[sentences.length - 1] += part
    else sentences.push(part)
  }
  return sentences.map(sentence => sentence.trim()).filter(Boolean)
}

/** Preserve the sentence's words while keeping each audio request within the API limit. */
export function splitSpeech(text: string): string[] {
  const spoken = text.replace(/\s+/gu, ' ').trim()
  const units: string[] = []
  let start = 0
  while (start < spoken.length) {
    let end = Math.min(start + MATERIAL_SPEECH_LIMIT, spoken.length)
    if (end < spoken.length && spoken[end] !== ' ') {
      const wordBoundary = spoken.lastIndexOf(' ', end - 1)
      if (wordBoundary > start) end = wordBoundary
      else if (/[\uD800-\uDBFF]/u.test(spoken[end - 1]) && /[\uDC00-\uDFFF]/u.test(spoken[end])) end--
    }
    units.push(spoken.slice(start, end))
    start = spoken[end] === ' ' ? end + 1 : end
  }
  return units
}

export interface MaterialSpeechPart {
  text: string
  lang: string
}

/** Keep the whole sentence as the reading position while switching local voices at script boundaries. */
export function splitMaterialSpeech(text: string, lang = 'en'): MaterialSpeechPart[] {
  const base = lang.split('-')[0].toLowerCase()
  const kana = /[\p{Script=Hiragana}\p{Script=Katakana}]/u
  const hangul = /\p{Script=Hangul}/u
  const han = /\p{Script=Han}/u
  const latin = /\p{Script=Latin}/u
  const chinese = base === 'zh' || base === 'yue' || base === 'cmn'
  const japanese = base === 'ja' || kana.test(text)
  const korean = base === 'ko' || hangul.test(text)
  const hanLang = chinese ? lang : japanese ? 'ja' : korean ? 'ko' : 'zh-CN'
  const latinLang = chinese || base === 'ja' || base === 'ko' ? 'en' : lang
  const parts: MaterialSpeechPart[] = []
  let partLang: string | undefined
  let buffer = ''
  const append = (value: string, locale: string) => {
    for (const chunk of splitSpeech(value)) parts.push({ text: chunk, lang: locale })
  }

  for (const character of text) {
    const next = han.test(character) ? hanLang : kana.test(character) ? 'ja' : hangul.test(character) ? 'ko'
      : latin.test(character) ? latinLang : /\p{L}/u.test(character) ? lang : undefined
    if (next && partLang && next !== partLang) {
      append(buffer, partLang)
      buffer = ''
    }
    partLang = next ?? partLang
    buffer += character
  }
  append(buffer, partLang ?? lang)
  return parts
}
