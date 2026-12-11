/**
 * LexiGuide 生产服务器
 *
 * 职责：托管 dist/ 静态文件 + 转发 /api/*（改写路径、注入密钥）。
 * 上游报错或连不上时把一条日志写到 stderr，前端那边只会静默退回 Mock。
 * 开发时由 Vite dev server 承担同样的代理职责（见 vite.config.ts）。
 */
import { createServer, request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { createReadStream, statSync } from 'node:fs'
import { join, extname, resolve, relative, isAbsolute, sep } from 'node:path'

/** /api/* → 硅基流动上游路径（与 vite.config.ts 的代理规则一致） */
const API_ROUTES = {
  '/api/llm': '/v1/chat/completions',
  '/api/tts': '/v1/audio/speech',
  '/api/asr': '/v1/audio/transcriptions',
}

/** 静态资源 MIME（浏览器对 module script / stylesheet 做严格 MIME 检查） */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mp3': 'audio/mpeg',
}

/** 路径存在且是目录 */
function isDirectory(path) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** 是不是完整的 http/https 地址（能被 URL 解析，且协议是 http: 或 https:） */
function isHttpUrl(value) {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

export async function startServer({
  port = 3000,
  host = '0.0.0.0',
  staticDir,
  upstream,
  apiKey,
  log = console.error,
} = {}) {
  // 监听之前就校验：否则服务器照样启动，只是每个 /api/* 都被上游 401、前端静默退回 Mock
  if (!apiKey) {
    throw new Error('缺少 SILICONFLOW_API_KEY：无法转发 /api/*，请通过环境变量或 .env 提供')
  }
  if (!isDirectory(staticDir)) {
    throw new Error(`静态目录不可用：${staticDir}（还没构建的话，请先运行 npm run build）`)
  }
  // 上游地址不合法时服务器同样照常启动，但第一个 /api/* 就会在转发时抛异常，进程直接退出
  if (!isHttpUrl(upstream)) {
    throw new Error(
      `UPSTREAM 必须是完整的 http(s) 地址（如 https://api.siliconflow.cn），收到：${upstream}`
    )
  }
  function notFound(res) {
    res.writeHead(404)
    res.end()
  }

  // 静态文件：/ → index.html
  function serveStatic(req, res, pathname) {
    const filePath =
      pathname === '/' ? join(staticDir, 'index.html') : resolve(staticDir, `.${pathname}`)
    // 拒绝解析后落在 staticDir 之外的路径（如 /../.env）
    const rel = relative(staticDir, filePath)
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return notFound(res)
    res.setHeader('content-type', MIME[extname(filePath)] ?? 'application/octet-stream')
    createReadStream(filePath)
      .on('error', () => notFound(res))
      .pipe(res)
  }

  // 转发到上游：改写路径、注入密钥；search 是客户端带来的查询串（含开头的 ?）
  function proxyApi(req, res, { pathname, search, upstreamPath }) {
    const target = new URL(upstreamPath, upstream)
    const headers = { ...req.headers, authorization: `Bearer ${apiKey}` }
    // 等价于 Vite 的 changeOrigin：Host 由 Node 按上游地址设置，不透传客户端的
    delete headers.host
    // 客户端断开后置为 true：撤回上游请求同样会触发下面的 error，但那不是上游故障
    let withdrawn = false
    const proxyReq = (target.protocol === 'https:' ? httpsRequest : httpRequest)(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || undefined, // 没写端口时用协议默认端口
        method: req.method,
        path: target.pathname + search,
        headers,
      },
      (proxyRes) => {
        // 上游报错时前端只会静默退回 Mock：记一条日志，运维才知道是密钥失效、欠费还是限流
        if (proxyRes.statusCode < 200 || proxyRes.statusCode >= 300) {
          log(`上游返回 ${proxyRes.statusCode}：${req.method} ${pathname}`)
        }
        res.writeHead(proxyRes.statusCode, proxyRes.headers)
        proxyRes.pipe(res)
        // 上游在响应完成前断开：销毁客户端响应，半截 body 不能被当成完整响应
        proxyRes.on('close', () => {
          if (!proxyRes.complete) res.destroy()
        })
        // 上游回了一半就断开时，请求对象不报错，错误出在响应对象上（它没挂监听器时 Node 根本
        // 不派发）；状态码是 2xx 的话上面那条日志也不会记。不留这一条，运维就看不到这次中断
        proxyRes.on('error', (err) => {
          if (!withdrawn) log(`上游响应中断：${req.method} ${pathname}（${err.code ?? err.message}）`)
        })
      }
    )
    // 上游连不上/中断：返回 502 让前端按 !res.ok 降级，否则会是未捕获异常、进程崩溃
    proxyReq.on('error', (err) => {
      if (!withdrawn) log(`上游请求失败：${req.method} ${pathname}（${err.code ?? err.message}）`)
      // 上游先回了响应、随后在上传中途断开时，响应头已经发给客户端：再写一次会抛
      // ERR_HTTP_HEADERS_SENT 让进程退出。这时只能断开客户端连接，半截响应不能当成完整的
      if (res.headersSent) return res.destroy()
      res.writeHead(502)
      res.end()
    })
    // 客户端断开（刷新页面/取消）：撤回还在进行的上游请求，不在上游留下半开连接
    res.on('close', () => {
      if (!res.writableFinished) {
        withdrawn = true
        proxyReq.destroy()
      }
    })
    req.pipe(proxyReq)
  }

  const server = createServer((req, res) => {
    // 查询串不参与路由（/?from=x 仍是首页，/api/llm?trace=1 仍走转发），原样带给上游
    const pathname = req.url.split('?', 1)[0]
    const upstreamPath = API_ROUTES[pathname]
    if (upstreamPath) {
      proxyApi(req, res, { pathname, search: req.url.slice(pathname.length), upstreamPath })
    } else {
      serveStatic(req, res, pathname)
    }
  })

  await new Promise((resolve) => server.listen(port, host, resolve))
  const actualPort = server.address().port
  return {
    port: actualPort,
    url: `http://${host}:${actualPort}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

/**
 * 直接运行（npm start）时的启动入口。
 * 配置全部来自环境变量；.env 由启动命令里的 node --env-file-if-exists 读入。
 */
async function main() {
  const port = process.env.PORT ? Number(process.env.PORT) : 3000
  const app = await startServer({
    port,
    // npm start 在项目根目录运行，dist/ 与 .env 都相对于工作目录
    staticDir: 'dist',
    upstream: process.env.UPSTREAM ?? 'https://api.siliconflow.cn',
    apiKey: process.env.SILICONFLOW_API_KEY,
  })
  console.log(`LexiGuide 已启动：http://localhost:${app.port}（托管 ./dist）`)
  // 托管平台/容器停止服务时发的是 SIGTERM：先关监听再退出
  process.on('SIGTERM', () => app.close().then(() => process.exit(0)))
}

// 仅在直接运行（node server.mjs）时启动，被 import 时不执行
if (import.meta.main) {
  main().catch((err) => {
    console.error(err.message)
    process.exit(1)
  })
}
