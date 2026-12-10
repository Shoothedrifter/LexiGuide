/**
 * LexiGuide 生产服务器
 *
 * 职责：托管 dist/ 静态文件 + 转发 /api/*（改写路径、注入密钥）。
 * 开发时由 Vite dev server 承担同样的代理职责（见 vite.config.ts）。
 */
import { createServer, request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { createReadStream } from 'node:fs'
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

export async function startServer({
  port = 3000,
  host = '0.0.0.0',
  staticDir,
  upstream,
  apiKey,
} = {}) {
  // 监听之前就校验：否则服务器照样启动，只是每个 /api/* 都被上游 401、前端静默退回 Mock
  if (!apiKey) {
    throw new Error('缺少 SILICONFLOW_API_KEY：无法转发 /api/*，请通过环境变量或 .env 提供')
  }
  function notFound(res) {
    res.writeHead(404)
    res.end()
  }

  // 静态文件：/ → index.html
  function serveStatic(req, res) {
    const filePath =
      req.url === '/' ? join(staticDir, 'index.html') : resolve(staticDir, `.${req.url}`)
    // 拒绝解析后落在 staticDir 之外的路径（如 /../.env）
    const rel = relative(staticDir, filePath)
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return notFound(res)
    res.setHeader('content-type', MIME[extname(filePath)] ?? 'application/octet-stream')
    createReadStream(filePath)
      .on('error', () => notFound(res))
      .pipe(res)
  }

  // 转发到上游：改写路径、注入密钥
  function proxyApi(req, res, upstreamPath) {
    const target = new URL(upstreamPath, upstream)
    const headers = { ...req.headers, authorization: `Bearer ${apiKey}` }
    // 等价于 Vite 的 changeOrigin：Host 由 Node 按上游地址设置，不透传客户端的
    delete headers.host
    const proxyReq = (target.protocol === 'https:' ? httpsRequest : httpRequest)(
      {
        protocol: target.protocol,
        hostname: target.hostname,
        port: target.port || undefined, // 没写端口时用协议默认端口
        method: req.method,
        path: target.pathname,
        headers,
      },
      (proxyRes) => {
        res.writeHead(proxyRes.statusCode, proxyRes.headers)
        proxyRes.pipe(res)
        // 上游在响应完成前断开：销毁客户端响应，半截 body 不能被当成完整响应
        proxyRes.on('close', () => {
          if (!proxyRes.complete) res.destroy()
        })
      }
    )
    // 上游连不上/中断：返回 502 让前端按 !res.ok 降级，否则会是未捕获异常、进程崩溃
    proxyReq.on('error', () => {
      res.writeHead(502)
      res.end()
    })
    // 客户端断开（刷新页面/取消）：撤回还在进行的上游请求，不在上游留下半开连接
    res.on('close', () => {
      if (!res.writableFinished) proxyReq.destroy()
    })
    req.pipe(proxyReq)
  }

  const server = createServer((req, res) => {
    const upstreamPath = API_ROUTES[req.url]
    if (upstreamPath) proxyApi(req, res, upstreamPath)
    else serveStatic(req, res)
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
