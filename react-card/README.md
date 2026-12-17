# react-card：學生數位名片 React 展示前端

版面模仿 `gradio-card/app.py`：左側（4）名片與 3D 學習歷程、右側（6）AI 分身聊天。
資料來自 `htdocs/rag_index.json` 的林宇辰範例（`src/data/linyuchen.json`）。

## 執行

```powershell
cd react-card
npm install
npm run dev
```

開啟 http://localhost:5173 。`npm run build` 會輸出到 `dist/`。

## 聊天：模擬模式與接後端

- 預設沒有設定 `VITE_CHAT_API`，使用 `src/api/chat.js` 裡的模擬回覆（關鍵字＋字元二元組比對 7 個段落，逐字串流），不需要 Ollama。
- 之後有後端時，複製 `.env.example` 成 `.env`，設定 `VITE_CHAT_API=/api/chat`（並在 `vite.config.js` 開 proxy），
  前端會 POST `{ message, history }`，後端回傳純文字串流或 NDJSON（每行 `{"delta": "..."}`）。
- 架構：瀏覽器 → 自己的後端（驗證、MySQL、RAG）→ Ollama。瀏覽器不直接呼叫 Ollama。

## 檔案

- `src/api/chat.js`：唯一的聊天入口 `streamReply()`
- `src/data/card.js`：解析【標題】段落、範例問題
- `src/components/PortfolioScene.jsx`：three.js（react-three-fiber）場景，7 個段落方塊繞著 AI 分身
- `src/components/CardPanel.jsx`、`ChatPanel.jsx`：左右兩欄
