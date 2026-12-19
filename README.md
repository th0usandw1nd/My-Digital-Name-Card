# My-Digital-Name-Card（數位名片 & 聊天機器人）

學生的數位名片網站，訪客可以看名片，也可以向「AI 分身」提問。

## 資料夾

| 位置 | 用途 |
|---|---|
| `frontend/` | 前端：瀏覽器看到的畫面（React + Vite） |
| `backend/` | 後端：帳號、登入、名片、管理、聊天（Python + FastAPI） |
| `backend/data/` | 資料庫 `app.db`（自動建立，不進 Git）與林宇辰範例 |
| `docs/` | 說明文件與討論紀錄 |

資料流向：瀏覽器 → 後端 → Ollama。瀏覽器不會直接連 Ollama。

## 啟動（PowerShell 或 cmd，開兩個視窗）

Ollama 網址等設定寫在 `backend/.env`，說明見 `backend/README.md`。

視窗一，後端：

```powershell
cd backend
uv sync
uv run fastapi dev main.py
```

視窗二，前端：

```powershell
cd frontend
npm install
npm run dev
```

打開 http://localhost:5173 。後端 API 的測試頁在 http://127.0.0.1:8000/docs 。

第一位管理員：先在網頁註冊，再到 `backend/` 執行 `uv run python manage.py make-admin 電子郵件`。

## 放上 GitHub Pages（前端）＋ 3050 筆電（後端）

```
訪客瀏覽器 ─▶ GitHub Pages（frontend 打包後的網頁）
     └─────▶ Tailscale Funnel 公開網址 ─▶ 3050 筆電：FastAPI + Ollama(bge-m3)
                                              └─ Tailscale 私人網路 ─▶ Debian：vLLM
```

- 推送 `main` 分支後，`.github/workflows/deploy-frontend.yml` 會自動打包 frontend 並發布。
- GitHub 設定：Settings → Pages → Source 選 **GitHub Actions**；
  Settings → Secrets and variables → Actions → **Variables** 新增 `VITE_API_BASE`，值是後端的公開網址（例如 `https://筆電名稱.xxx.ts.net`，最後不要加 `/`）。
- 後端 `backend/.env` 要加上 `ALLOWED_ORIGINS=https://帳號.github.io` 和 `COOKIE_SECURE=1`。
- 網頁網址會是 `https://帳號.github.io/專案名稱/`，名片頁是 `…/#/u/名片網址`。
- 前端在不同網站時，登入改用權杖（存在瀏覽器的 localStorage），見 `backend/auth.py` 開頭的說明。
