import sharp from 'sharp'
import { recognizePage } from './ocr.ts'
import { MaterialParseError } from './parser.ts'
import type { ParsedMaterialPage } from './parser.ts'

const maxImagePixels = 16_000_000

export async function recognizeRaster(preview: Buffer, pageNumber: number, executable: string): Promise<ParsedMaterialPage> {
  try {
    const recognized = await recognizePage(preview, pageNumber, { executable })
    return { pageNumber, preview, ...recognized }
  } catch (error) {
    const ocrIssue = error instanceof MaterialParseError && error.code === 'OCR_UNAVAILABLE' ? error.code : 'OCR_FAILED'
    return { pageNumber, preview, status: 'needs_review', segments: [], ocrIssue }
  }
}

export async function extractImage(path: string, kind: 'jpeg' | 'png', executable: string): Promise<ParsedMaterialPage> {
  let preview: Buffer
  try {
    const image = sharp(path, { limitInputPixels: maxImagePixels, failOn: 'error' })
    const { format, width, height, pages } = await image.metadata()
    if (format !== kind || !width || !height || (pages ?? 1) !== 1) throw new MaterialParseError('IMAGE_INVALID')
    if (width * height > maxImagePixels) throw new MaterialParseError('IMAGE_TOO_LARGE')
    // Auto-orient the camera image, then write a bounded PNG without EXIF or other metadata.
    preview = await image.autoOrient()
      .resize({ width: 1850, height: 2200, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#fff' })
      .png()
      .toBuffer()
  } catch (error) {
    if (error instanceof MaterialParseError) throw error
    if (error instanceof Error && /exceeds pixel limit/i.test(error.message)) throw new MaterialParseError('IMAGE_TOO_LARGE')
    throw new MaterialParseError('IMAGE_INVALID')
  }
  return recognizeRaster(preview, 1, executable)
}
