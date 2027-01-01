import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const demo = loadEnv(mode, process.cwd()).VITE_WADE_DEMO === '1'
  const backendHost = process.env.LEXIGUIDE_API_HOST ?? '127.0.0.1'
  const backendAuthority = backendHost.includes(':') ? `[${backendHost}]` : backendHost
  return {
    plugins: [react(), demo && {
      name: 'wade-demo',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'wade-demo.json', source: '{"demo":true}' })
      },
    }],
    server: {
      port: 5273,
      strictPort: true,
      open: false,
      fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/materials/**', '**/sessions/**', '**/backend/**'] },
      proxy: {
        // 开发与生产共用 Node 编排服务，Vite 不再持有密钥或模型路由。
        '/api': {
          target: `http://${backendAuthority}:${process.env.LEXIGUIDE_API_PORT ?? process.env.PORT ?? '3001'}`,
          changeOrigin: true,
        },
      },
    },
  }
})
