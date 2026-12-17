# backend：數位名片後端（FastAPI）

## 執行（Windows PowerShell）

```powershell
cd backend
uv sync
uv run fastapi dev main.py
```

沒有 Ollama 時用假模式（假向量＋假回答，流程全部能跑）：

```powershell
$env:FAKE_OLLAMA="1"; uv run fastapi dev main.py
```

打開 http://127.0.0.1:8000/docs 可以直接測試每個 API。
Ollama 在別台電腦時：`$env:OLLAMA_URL="http://192.168.x.x:11434"`。

## 設定管理員、重設密碼

先在網頁上註冊，再執行：

```powershell
uv run python manage.py make-admin 電子郵件
uv run python manage.py reset-password 電子郵件
```

## 檔案

| 檔案 | 用途 |
|---|---|
| `main.py` | 程式入口、AI 分身聊天與語意檢索 |
| `db.py` | 資料表：使用者、登入紀錄、名片 |
| `auth.py` | 註冊、登入、登出、權限檢查 |
| `cards.py` | 名片的內容格式與長度限制 |
| `card_routes.py` | 訪客看名片、學生編輯、管理員審核 |
| `manage.py` | 管理指令 |
| `tests/` | 自動測試，執行 `uv run pytest` |
| `data/sample_card.json` | 林宇辰範例，第一次啟動時放入資料庫 |
| `data/app.db` | 資料庫，第一次啟動時自動建立，**不會放進 Git，請自行備份** |

## 名片的狀態

草稿 → 送審 → 通過（公開）或退回（附原因）。
已公開的名片再修改時，訪客會繼續看到上次通過的版本，直到新版本通過。

## 正式上線前

- 目前不會寄驗證信，只檢查電子郵件的格式，所以無法確認信箱是不是本人的。要加上驗證信和「忘記密碼」，需要先準備寄信服務（SMTP）。
- 使用 https，並設定 `$env:COOKIE_SECURE="1"`。
- 資料表的欄位有變動時，現有的 `app.db` 不會自動更新，屆時需要加入 Alembic 這類遷移工具。
