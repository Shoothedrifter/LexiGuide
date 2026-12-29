import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(() => {
  const backendHost = process.env.LEXIGUIDE_API_HOST ?? '127.0.0.1'
  const backendAuthority = backendHost.includes(':') ? `[${backendHost}]` : backendHost
  return {
    plugins: [react()],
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
