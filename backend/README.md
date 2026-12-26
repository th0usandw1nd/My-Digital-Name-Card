# backend：My-Digital-Name-Card 後端（FastAPI）

## 執行

- 打開 PowerShell 或 cmd： 

```
cd backend
uv sync
uv run fastapi dev main.py
```
在瀏覽器輸入 http://127.0.0.1:8000/docs 可以直接測試每個 API。

## 設定（.env）

- 設定寫在 `backend/.env`。
- 在新機器上執行後端時，先把 `.env.example` 複製一份，改名成 `.env`，再輸入需要的項目，例如：

```
OLLAMA_URL=http://192.168.x.x:11434
```

- 沒有 Ollama 時設定 `FAKE_OLLAMA=1`，會用模擬回答。
- 語音模式需要 `GEMINI_API_KEY`（到 https://aistudio.google.com/apikey 申請）。金鑰只放在後端，網頁拿到的是只能用一次的臨時金鑰，見 `voice.py`。


## 設定管理員、重設密碼

先在網頁上註冊，再執行：

```powershell
uv run python manage.py make-admin 你的電子郵件
uv run python manage.py reset-password 你的電子郵件
```

## 檔案

| 檔案 | 用途 |
|---|---|
| `main.py` | 程式入口 |
| `llm.py` | 呼叫聊天模型：Ollama 或與 OpenAI 相容的 API（取決於 `.env` ） |
| `prompts.py` | AI 分身的提示詞與規則（文字聊天和語音共用） |
| `voice.py` | 語音模式：向 Gemini 申請臨時金鑰給瀏覽器 |
| `rag.py` | 把展品說明向量化、做檢索增強 |
| `config.py` | 讀取 `.env` |
| `db.py` | 資料表：使用者、登入紀錄、名片、頭像、展品圖片 |
| `auth.py` | 註冊、登入、登出、修改名片網址、權限檢查 |
| `cards.py` | 名片的內容格式與長度限制（基本資料 + 最多 8 件展品） |
| `card_routes.py` | 名片相關動作：閱覽、編輯、管理員查看和刪除 |
| `avatars.py` | 頭像的上傳、更換、移除與顯示 |
| `images.py` | 展品圖片的上傳與顯示|
| `manage.py` | 管理指令 |
| `tests/` | 功能測試，執行 `uv run pytest` |
| `data/sample_card.json` | 範例 |
| `data/app.db` | 資料庫，**不會放進 Git，請自行備份** |

## 誰可以做什麼

- **學生**：編輯與儲存自己的名片。姓名、學校與目標必填，其餘展品選填，最多 8 件，每件要有標題和說明，可以附一張圖片或一段 YouTube 影片。
- **訪客**：閱覽所有已公開的名片，和 AI 分身聊天。
- **管理員**：在 `/admin` 可以看到所有名片（包含還沒有內容的），有權限刪除任何名片。


