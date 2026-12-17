import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 之後接後端時，可把 /api 代理到 FastAPI 或 PHP（例如 http://127.0.0.1:8000），
// 瀏覽器只呼叫自己的後端，不直接呼叫 Ollama。
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:8000' },
  },
})
