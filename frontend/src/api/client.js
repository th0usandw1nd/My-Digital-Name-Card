// 呼叫後端的共用函式。登入用的 cookie 由瀏覽器自動帶上，這裡不用處理。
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
    response = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'Content-Type': isFile ? body.type : 'application/json' } : undefined,
      body: body && !isFile ? JSON.stringify(body) : body,
    })
  } catch {
    throw new ApiError('連不上後端，請確認後端已經啟動', 0)
  }
  if (response.status === 204) return null
  const data = await response.json().catch(() => undefined)
  if (response.ok) return data
  if (typeof data?.detail === 'string') throw new ApiError(data.detail, response.status)
  if (response.status === 422) throw new ApiError('有欄位的格式或長度不符合規定', 422)
  throw new ApiError(`後端沒有正常回應（HTTP ${response.status}），請確認後端已經啟動`, response.status)
}
