# 數位名片 & 聊天機器人

學生的數位名片網站，訪客可以看名片，也可以向「AI 分身」提問。

## 資料夾

| 位置 | 用途 |
|---|---|
| `frontend/` | 前端：瀏覽器看到的畫面（React + Vite） |
| `backend/` | 後端：帳號、登入、名片、審核、聊天（Python + FastAPI） |
| `backend/data/` | 資料庫 `app.db`（自動建立，不進 Git）與林宇辰範例 |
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

第一位管理員：先在網頁註冊，再到 `backend/` 執行 `uv run python manage.py make-admin 電子郵件`。
