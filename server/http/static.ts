import type { IncomingMessage, ServerResponse } from 'node:http'
import { createReadStream } from 'node:fs'
import { realpath, stat } from 'node:fs/promises'
import { resolve, relative, extname, isAbsolute, sep } from 'node:path'
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mp3': 'audio/mpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json' }
export async function serveStatic(req: IncomingMessage, res: ServerResponse, dir: string | undefined, pathname: string) {
  const missing = () => { res.writeHead(404); res.end() }
  if (!dir || !['GET', 'HEAD'].includes(req.method ?? '')) return missing()
  try {
    const root = await realpath(dir)
    const path = decodeURIComponent(pathname)
    const appEntry = path === '/' || path === '/materials' || path === '/materials/'
    const target = await realpath(resolve(root, appEntry ? './index.html' : `.${path}`))
    const rel = relative(root, target)
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel) || !(await stat(target)).isFile()) return missing()
    res.setHeader('content-type', MIME[extname(target)] ?? 'application/octet-stream')
    if (req.method === 'HEAD') return res.end()
    createReadStream(target).on('error', () => { if (res.headersSent) res.destroy(); else missing() }).pipe(res)
  } catch { missing() }
}
