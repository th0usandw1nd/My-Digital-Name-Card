# My-Digital-Name-Card（數位名片 & 聊天機器人）

## GitHub Page

https://th0usandw1nd.github.io/My-Digital-Name-Card/

## 資料夾

| 位置 | 用途 |
|---|---|
| `frontend/` | 前端（React + Vite） |
| `backend/` | 後端：帳號、登入、名片、管理、聊天（Python + FastAPI） |
| `backend/data/` | 資料庫 `app.db`|


## 啟動
用 PowerShell 或 cmd 開兩個視窗：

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

- 然後打開 http://localhost:5173 。
- API 的測試頁在 http://127.0.0.1:8000/api/health 。

第一位管理員：先在網頁註冊，再到 `backend/` 執行 `uv run python manage.py make-admin 電子郵件`。

## 目前的託管結構

```
訪客瀏覽器 ─▶ GitHub Pages（frontend 打包後的網頁）
     └─────▶ Tailscale Funnel 公開網址 ─▶  私人電腦：FastAPI + Ollama(bge-m3)
                                              └─ Tailscale 私人網路 ─▶ Debian：vLLM
```

要修改後端的託管的話：
- GitHub 設定：Settings → Pages → Source 選 **GitHub Actions**；
  Settings → Secrets and variables → Actions → **Variables** 新增 `VITE_API_BASE`，value 填入後端的公開網址（以目前的 tailscale 服務來說， `https://筆電名稱.xxx.ts.net`）（記得最後不要加 `/`！）。
- 後端 `backend/.env` 要加上 `ALLOWED_ORIGINS=https://帳號.github.io` 和 `COOKIE_SECURE=1`。
- 網頁網址會是 `https://帳號.github.io/專案名稱/`，名片頁是 `…/#/u/名片網址`。

## 前端 & 後端
- 詳情見各自的 `../frontend/README.md` 與 `../backend/README.md`。

