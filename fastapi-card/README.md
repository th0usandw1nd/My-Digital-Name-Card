# fastapi-card：數位名片聊天後端（FastAPI）

把 `htdocs/chat.php` 的三個 API 改寫成 FastAPI，回傳格式直接配合 `react-card`。

| chat.php | FastAPI |
|---|---|
| `GET  chat.php?rag=load` | `GET  /api/rag` |
| `POST chat.php?rag=save` | `POST /api/rag`（NDJSON 進度串流） |
| `POST chat.php?api=1`    | `POST /api/chat`（NDJSON，每行 `{"delta": "..."}`） |
| （無）                   | `GET  /api/health`（看 Ollama 連不連得到） |

## 執行（Windows PowerShell）

```powershell
cd fastapi-card
uv sync                      # 第一次：安裝 FastAPI、uvicorn、httpx
uv run fastapi dev main.py   # 有 Ollama（qwen3:8b、bge-m3 已 pull）
```

沒有 Ollama 時用假模式（假向量＋假回答，流程全部能跑）：

```powershell
$env:FAKE_OLLAMA="1"; uv run fastapi dev main.py
```

打開 http://127.0.0.1:8000/docs 可以直接在瀏覽器裡測試每個 API。

Ollama 在別台電腦：`$env:OLLAMA_URL="http://192.168.x.x:11434"`。
RAG 檔案預設讀寫 `../htdocs/rag_index.json`（和 chat.php 共用），可用 `$env:RAG_FILE` 改。

## 接上 react-card

1. `react-card/.env`：`VITE_CHAT_API=/api/chat`
2. `react-card/vite.config.js`：打開 `proxy: { '/api': 'http://127.0.0.1:8000' }`
3. 重新 `npm run dev`
