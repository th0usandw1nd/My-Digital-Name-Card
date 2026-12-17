# frontend：數位名片前端（React + Vite）

## 執行

```powershell
cd frontend
npm install
npm run dev
```

開啟 http://localhost:5173 ，後端也要同時啟動（見 `../backend/README.md`）。
沒有後端時，可以看離線範例：http://localhost:5173/demo 。

## 頁面

| 網址 | 檔案 | 用途 |
|---|---|---|
| `/` | `src/pages/HomePage.jsx` | 所有公開的名片 |
| `/login` | `src/pages/LoginPage.jsx` | 登入與註冊 |
| `/u/名片網址` | `src/pages/CardPage.jsx` | 個人名片頁；登入的本人會多出編輯按鈕 |
| `/admin` | `src/pages/AdminPage.jsx` | 管理員查看和刪除所有名片 |
| `/demo` | `src/pages/CardPage.jsx` | 離線範例，聊天是模擬的 |

## 其他檔案

- `src/api/client.js`：呼叫後端的共用函式
- `src/api/chat.js`：唯一的聊天入口 `streamReply()`，連不上後端時自動改用模擬回覆
- `src/auth.jsx`：記住現在是誰登入
- `src/components/CardEditor.jsx`：編輯名片的表單
- `src/components/CardPanel.jsx`、`ChatPanel.jsx`：左右兩欄
- `src/components/PortfolioScene.jsx`：three.js 場景，每個段落是一個方塊

前端隱藏按鈕只是為了畫面清楚，真正的權限檢查都在後端。
