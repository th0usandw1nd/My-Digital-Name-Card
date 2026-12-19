# backend：My-Digital-Name-Card 後端（FastAPI）

## 執行

PowerShell 和 cmd 都可以使用：

```
cd backend
uv sync
uv run fastapi dev main.py
```

打開 http://127.0.0.1:8000/docs 可以直接測試每個 API。

## 設定（.env）

設定寫在 `backend/.env`。新電腦上先把 `.env.example` 複製成 `.env`，再打開需要的項目，例如：

```
OLLAMA_URL=http://192.168.x.x:11434
```

- Ollama 在同一台電腦時，不用設定 `OLLAMA_URL`。
- 沒有 Ollama 時設定 `FAKE_OLLAMA=1`，會用假向量和假回答，流程全部能跑。
- 聊天想改用 vLLM、Gemini、Groq 這類 OpenAI 相容 API 時，設定 `CHAT_API_URL`、`CHAT_API_KEY`、`CHAT_MODEL`（範例見 `.env.example`）。向量仍由 Ollama 的 bge-m3 計算，所以 Ollama 還是要開著。
- 改完要重新啟動後端（按 Ctrl+C 停止，再執行一次）。
- `.env` 不會進 Git。終端機或 Windows 裡若有同名的環境變數，會優先於 `.env`。

## 設定管理員、重設密碼

先在網頁上註冊，再執行：

```powershell
uv run python manage.py make-admin 電子郵件
uv run python manage.py reset-password 電子郵件
```

## 檔案

| 檔案 | 用途 |
|---|---|
| `main.py` | 程式入口、AI 分身聊天 |
| `llm.py` | 呼叫聊天模型：Ollama 或 OpenAI 相容 API（由 `.env` 決定） |
| `rag.py` | 把展品說明切段、用 bge-m3 轉成向量、找出最相關的片段 |
| `config.py` | 讀取 `.env`，集中管理所有設定 |
| `db.py` | 資料表：使用者、登入紀錄、名片、頭像、展品圖片 |
| `auth.py` | 註冊、登入、登出、修改名片網址、權限檢查 |
| `cards.py` | 名片的內容格式與長度限制（基本資料 + 最多 8 件展品） |
| `card_routes.py` | 訪客看名片、學生編輯、管理員查看和刪除 |
| `avatars.py` | 頭像的上傳、更換、移除與顯示（圖片存在資料庫裡） |
| `images.py` | 展品圖片的上傳與顯示，沒用到的圖片在儲存名片時刪除 |
| `manage.py` | 管理指令 |
| `tests/` | 自動測試，執行 `uv run pytest` |
| `data/sample_card.json` | 林宇辰範例，第一次啟動時放入資料庫 |
| `data/app.db` | 資料庫，第一次啟動時自動建立，**不會放進 Git，請自行備份** |

## 誰可以做什麼

- **學生**：編輯自己的名片，儲存後直接公開，不需要審核。姓名、學校、目標必填；展品最多 8 件，每件要有標題和說明，可以附一張圖片或一段 YouTube 影片。
- **訪客**：看所有公開的名片，和 AI 分身聊天，不能編輯。
- **管理員**：在 `/admin` 看到所有名片（包含還沒有內容的），並可以刪除（頭像和展品圖片會一起刪除）。刪除後無法復原，但帳號會保留，學生可以重新填寫。

## 名片如何變成 AI 分身的資料（RAG）

1. 學生按「儲存」，後端先把文字存進資料庫。
2. 每件展品的說明各切成最多 350 字的小段，用 Ollama 的 `bge-m3` 轉成向量，存在同一張名片的 `search_index`。沒有修改的小段沿用舊向量。
3. 訪客提問時，只把問題轉成向量，找出最相關的 3 小段交給 `qwen3:8b` 回答。最相關的小段夠相似（`rag.py` 的 `TOPIC_MIN_SCORE`）時，前端的 3D 展廳會把鏡頭移到那件展品。

儲存時如果 Ollama 沒開，文字仍會存好，向量則在第一次有人聊天時補算。
要換向量模型時修改 `.env` 的 `EMBED_MODEL`，舊向量會自動重算。

## 正式上線前

- 目前不會寄驗證信，只檢查電子郵件的格式，所以無法確認信箱是不是本人的。要加上驗證信和「忘記密碼」，需要先準備寄信服務（SMTP）。
- 使用 https，並在 `.env` 設定 `COOKIE_SECURE=1`。
- 資料表的欄位有變動時，現有的 `app.db` 不會自動更新，屆時需要加入 Alembic 這類遷移工具。
