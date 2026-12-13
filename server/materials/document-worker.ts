import { extractPdf } from './pdf-extract.ts'
import { MaterialParseError } from './parser.ts'
import type { MaterialWorkerMessage, ParsedMaterialPage } from './parser.ts'
import { extractImage } from './raster.ts'

function send(message: MaterialWorkerMessage): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!process.send || !process.connected) return reject(new Error('父进程已断开'))
    process.send(message, error => { if (error) reject(error); else resolve() })
  })
}

async function run(path: string, kind: string, executable: string) {
  const publish = (page: ParsedMaterialPage, pageCount: number) => send({ type: 'page', page, pageCount })
  try {
    if (kind === 'pdf') await extractPdf(path, executable, publish)
    else if (kind === 'jpeg' || kind === 'png') await publish(await extractImage(path, kind, executable), 1)
    else throw new MaterialParseError('PARSE_FAILED')
    await send({ type: 'complete' })
  } catch (error) {
    await send({ type: 'failed', code: error instanceof MaterialParseError ? error.code : 'PARSE_FAILED' })
  }
}

try { await run(process.argv[2], process.argv[3], process.argv[4]) }
finally { if (process.connected) process.disconnect?.() }
