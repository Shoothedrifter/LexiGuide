import { extractPdf } from './pdf-extract.ts'
import { MaterialParseError } from './parser.ts'
import type { PdfWorkerResult } from './parser.ts'

async function run(path: string): Promise<PdfWorkerResult> {
  try { return { ok: true, pages: await extractPdf(path) } }
  catch (error) {
    return { ok: false, code: error instanceof MaterialParseError ? error.code : 'PDF_INVALID' }
  }
}

const reply = await run(process.argv[2])
process.send?.(reply, error => {
  if (error) process.exitCode = 1
  process.disconnect?.()
})
