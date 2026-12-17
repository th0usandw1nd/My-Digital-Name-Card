# backend：數位名片聊天後端（FastAPI）

改寫自舊 PHP 版 `chat.php` 的三個 API，回傳格式直接配合 `frontend`。

| chat.php | FastAPI |
|---|---|
| `GET  chat.php?rag=load` | `GET  /api/rag` |
| `POST chat.php?rag=save` | `POST /api/rag`（NDJSON 進度串流） |
| `POST chat.php?api=1`    | `POST /api/chat`（NDJSON，每行 `{"delta": "..."}`） |
| （無）                   | `GET  /api/health`（看 Ollama 連不連得到） |

## 執行（Windows PowerShell）

```powershell
cd backend
uv sync                      # 第一次：安裝 FastAPI、uvicorn、httpx
uv run fastapi dev main.py   # 有 Ollama（qwen3:8b、bge-m3 已 pull）
```

沒有 Ollama 時用假模式（假向量＋假回答，流程全部能跑）：

```powershell
$env:FAKE_OLLAMA="1"; uv run fastapi dev main.py
```

打開 http://127.0.0.1:8000/docs 可以直接在瀏覽器裡測試每個 API。

Ollama 在別台電腦：`$env:OLLAMA_URL="http://192.168.x.x:11434"`。
RAG 檔案預設讀寫 `backend/data/rag_index.json`，可用 `$env:RAG_FILE` 改。

## 接上 frontend

1. 把 `frontend/.env.example` 複製成 `frontend/.env`，內容設為 `VITE_CHAT_API=/api/chat`
2. `frontend/vite.config.js` 的 proxy 已經把 `/api` 轉到 `http://127.0.0.1:8000`，不用再改
3. 重新 `npm run dev`
