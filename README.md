# 數位名片 & 聊天機器人

學生的數位名片網站，訪客可以看名片，也可以向「AI 分身」提問。

## 資料夾

| 位置 | 用途 |
|---|---|
| `frontend/` | 前端：瀏覽器看到的畫面（React + Vite） |
| `backend/` | 後端：聊天、資料檢索，以後也放登入與權限檢查（Python + FastAPI） |
| `backend/data/` | 後端讀取的名片資料與語意索引（目前只有林宇辰範例） |
| `docs/` | 說明文件與討論紀錄 |

資料流向：瀏覽器 → 後端 → Ollama。瀏覽器不會直接連 Ollama。

## 啟動（Windows PowerShell，開兩個視窗）

視窗一，後端：

```powershell
cd backend
uv sync
$env:FAKE_OLLAMA="1"     # 這台電腦沒有 Ollama 時才需要這行
uv run fastapi dev main.py
```

視窗二，前端：

```powershell
cd frontend
npm install              # 第一次才需要
npm run dev
```

打開 http://localhost:5173 。後端 API 的測試頁在 http://127.0.0.1:8000/docs 。

第一次在新電腦執行時，先把 `frontend/.env.example` 複製成 `frontend/.env`，
並填入 `VITE_CHAT_API=/api/chat`，前端才會使用後端；留空則使用模擬回覆。
