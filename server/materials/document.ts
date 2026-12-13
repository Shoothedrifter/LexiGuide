import { fork } from 'node:child_process'
import { MaterialParseError, parseFixture } from './parser.ts'
import type { MaterialParser, MaterialWorkerMessage, ParsedMaterialPage } from './parser.ts'

/** 渲染、图像解码和本地 OCR 在短生命周期子进程中运行。 */
export const createDocumentParser = (executable: string): MaterialParser => async (input) => {
  const { path, kind, signal, onPage } = input
  signal.throwIfAborted()
  if (kind === 'text') return parseFixture(input)
  return new Promise((resolve, reject) => {
    const detached = process.platform !== 'win32'
    const child = fork(new URL('./document-worker.ts', import.meta.url), [path, kind, executable], {
      detached, execArgv: ['--max-old-space-size=192'], serialization: 'advanced',
      env: { PATH: process.env.PATH, TESSDATA_PREFIX: process.env.TESSDATA_PREFIX, SystemRoot: process.env.SystemRoot },
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    })
    const pages: ParsedMaterialPage[] = []
    let publications = Promise.resolve()
    let complete = false
    let failure: unknown
    const terminate = (error: unknown) => {
      failure ??= error
      // Also stop a Tesseract child that is still recognizing a page.
      if (detached && child.pid) {
        try { process.kill(-child.pid, 'SIGKILL') }
        catch { child.kill('SIGKILL') }
      } else child.kill('SIGKILL')
    }
    const abort = () => terminate(signal.reason)
    const timer = setTimeout(() => terminate(new MaterialParseError(kind === 'pdf' ? 'PDF_TIMEOUT' : 'OCR_FAILED')), 50000)
    timer.unref()
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    child.on('message', value => {
      const message = value as MaterialWorkerMessage
      if (message.type === 'page') {
        pages.push(message.page)
        if (onPage) publications = publications
          .then(() => onPage(message.page, message.pageCount))
          .catch(terminate)
      } else if (message.type === 'complete') complete = true
      else if (message.type === 'failed') failure ??= new MaterialParseError(message.code)
    })
    child.once('error', error => { failure ??= error })
    child.once('close', async code => {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      await publications
      if (failure) reject(failure)
      else if (code !== 0 || !complete) reject(new MaterialParseError('PARSE_FAILED'))
      else resolve({ pages })
    })
  })
}
