import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  // 显式加载 .env（'' 前缀 = 不过滤，读取全部键）
  const env = loadEnv(mode, process.cwd(), '')
  const apiKey = env.SILICONFLOW_API_KEY

  return {
    plugins: [react()],
    server: {
      port: 5273,
      open: false,
      proxy: {
        // LLM 代理：浏览器同源请求 → 硅基流动（密钥服务端注入，不进前端包）
        '/api/llm': {
          target: 'https://api.siliconflow.cn',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/llm/, '/v1/chat/completions'),
          headers: {
            Authorization: `Bearer ${apiKey ?? ''}`,
          },
        },
        // TTS 代理：CosyVoice2 高品质语音合成
        '/api/tts': {
          target: 'https://api.siliconflow.cn',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/tts/, '/v1/audio/speech'),
          headers: {
            Authorization: `Bearer ${apiKey ?? ''}`,
          },
        },
        // ASR 代理：SenseVoiceSmall 语音识别（学生语音输入）
        '/api/asr': {
          target: 'https://api.siliconflow.cn',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api\/asr/, '/v1/audio/transcriptions'),
          headers: {
            Authorization: `Bearer ${apiKey ?? ''}`,
          },
        },
      },
    },
  }
})
