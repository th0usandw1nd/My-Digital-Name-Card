# frontend：My-Digital-Name-Card 前端（React + Vite）

## 執行

- 打開 PowerShell 或 cmd： 
```powershell
cd frontend
npm install
npm run dev
```

- 然後打開 http://localhost:5173 。
- 後端也要同時啟動（見 `../backend/README.md`）。沒有後端時，只能看的到離線範例：http://localhost:5173/demo 。

## 頁面

| 網址 | 檔案 | 用途 |
|---|---|---|
| `/` | `src/pages/HomePage.jsx` | 所有公開的名片 |
| `/login` | `src/pages/LoginPage.jsx` | 登入與註冊 |
| `/u/名片網址` | `src/pages/CardPage.jsx` | 個人名片頁；登入的本人會多出編輯按鈕 |
| `/profile` | `src/pages/ProfilePage.jsx` | 個人資料：電子郵件、頭像和名片網址 |
| `/admin` | `src/pages/AdminPage.jsx` | 管理員後台 |
| `/demo` | `src/pages/CardPage.jsx` | 離線範例 |

## 其他檔案

- `src/App.jsx`：每一頁共用的頂部列和側欄，以及網址與頁面的對應。
- `src/components/Sidebar.jsx`：側欄的選單項目。
- `src/api/avatar.js`：上傳前把圖片裁成 256×256。
- `src/data/card.js`：整理名片內容、產生預設的範例問題。
- `src/api/client.js`：呼叫後端的共用函式。
- `src/api/chat.js`：唯一的聊天入口 `streamReply()`，沒連上模型時會改用模擬回覆。
- `src/auth.jsx`：記住現在是誰登入。
- `src/components/CardEditor.jsx`：編輯名片的表單。
- `src/components/CardPanel.jsx`、`ChatPanel.jsx`：左右兩欄。
- `src/components/PortfolioScene.jsx`：three.js 場景。
- `src/components/VoicePanel.jsx`、`VoiceAvatar.jsx`：語音模式和它的人物模型（。
- `src/assets/models/`：壓縮過的人物模型（VRM）。
- `src/assets/animations/`：人物的動作（VRMA）。來源與授權見資料夾裡的 `LICENSE.txt`。

