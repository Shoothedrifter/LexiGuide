import { fork } from 'node:child_process'
import { MaterialParseError } from './parser.ts'
import type { MaterialParser, PdfWorkerResult } from './parser.ts'

/** PDF.js 和原页渲染在短生命周期子进程中运行，避免阻塞会话 API。 */
export const parsePdf: MaterialParser = async ({ path, signal }) => {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = fork(new URL('./pdf-worker.ts', import.meta.url), [path], {
      env: {}, execArgv: ['--max-old-space-size=192'], serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    })
    let reply: PdfWorkerResult | undefined
    let failure: unknown
    const terminate = (error: unknown) => {
      failure ??= error
      child.kill('SIGKILL')
    }
    const abort = () => terminate(signal.reason)
    const timer = setTimeout(() => terminate(new MaterialParseError('PDF_TIMEOUT')), 20000)
    timer.unref()
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    child.once('message', value => { reply = value as PdfWorkerResult })
    child.once('error', error => { failure ??= error })
    child.once('close', code => {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      if (failure) reject(failure)
      else if (code !== 0 || !reply) reject(new MaterialParseError('PARSE_FAILED'))
      else if (!reply.ok) reject(new MaterialParseError(reply.code))
      else resolve({ pages: reply.pages })
    })
  })
}
