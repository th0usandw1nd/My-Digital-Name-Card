import { useEffect, useState } from 'react'
import { apiUrl, authHeaders } from '../api/client.js'

// 圓形頭像；沒有上傳圖片時，顯示姓名的第一個字。
// src 是後端給的網址（/api/...）。自己的頭像（/api/me/avatar）要登入才看得到，
// 而 <img> 沒辦法帶登入權杖，所以先用 fetch 下載，再交給 <img> 顯示。
export default function Avatar({ src, name }) {
  const [mine, setMine] = useState(null)
  const isMine = src?.startsWith('/api/me/')

  useEffect(() => {
    if (!isMine) return
    let url = null
    let cancelled = false
    fetch(apiUrl(src), { headers: authHeaders() })
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (blob && !cancelled) setMine((url = URL.createObjectURL(blob)))
      })
      .catch(() => {})
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
      setMine(null)
    }
  }, [src, isMine])

  const shown = isMine ? mine : src && apiUrl(src)
  return <div className="avatar">{shown ? <img src={shown} alt={`${name}的頭像`} /> : name.slice(0, 1)}</div>
}
