import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 開發時，/api 開頭的請求會轉給 FastAPI（port 8000）。
// changeOrigin: false 保留原本的網址，後端才能確認請求來自我們自己的網頁。
export default defineConfig({
  plugins: [react()],
  base: './', // 用相對路徑載入檔案，放在 GitHub Pages 的 /專案名稱/ 底下也找得到
  server: {
    port: 5173,
    proxy: { '/api': { target: 'http://127.0.0.1:8000', changeOrigin: false } },
  },
})
