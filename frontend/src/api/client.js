// 呼叫後端的共用函式。
//
// 後端網址：開發時是空字串，/api 由 Vite 轉給本機的後端（見 vite.config.js）。
// 放上 GitHub Pages 時，打包前設定 VITE_API_BASE（例如 https://筆電名稱.xxx.ts.net），
// 所有請求就會送到那裡。
export const API_BASE = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '')
export const apiUrl = (path) => `${API_BASE}${path}` // path 以 /api 開頭

// 登入權杖：前端和後端在不同網站時，瀏覽器常會擋掉 cookie，
// 所以登入後把後端給的權杖存在 localStorage，每次請求自己放進 Authorization 標頭。
const TOKEN_KEY = 'card_token'
export function authHeaders() {
  const token = localStorage.getItem(TOKEN_KEY)
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

// body 可以是一般資料（轉成 JSON），或圖片檔（Blob，直接送出）。
export async function api(path, { method = 'GET', body } = {}) {
  const isFile = body instanceof Blob
  let response
  try {
    response = await fetch(apiUrl(`/api${path}`), {
      method,
      headers: { ...authHeaders(), ...(body && { 'Content-Type': isFile ? body.type : 'application/json' }) },
      body: body && !isFile ? JSON.stringify(body) : body,
    })
  } catch {
    throw new ApiError('連不上後端，請確認後端已經啟動', 0)
  }
  if (path === '/auth/logout' || response.status === 401) localStorage.removeItem(TOKEN_KEY)
  if (response.status === 204) return null
  const data = await response.json().catch(() => undefined)
  if (response.ok) {
    if (data?.token) localStorage.setItem(TOKEN_KEY, data.token) // 註冊、登入成功
    return data
  }
  if (typeof data?.detail === 'string') throw new ApiError(data.detail, response.status)
  if (response.status === 422) throw new ApiError('有欄位的格式或長度不符合規定', 422)
  throw new ApiError(`後端沒有正常回應（HTTP ${response.status}），請確認後端已經啟動`, response.status)
}
