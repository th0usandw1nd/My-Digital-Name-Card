import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { toAvatar } from '../api/avatar.js'
import { api } from '../api/client.js'
import { useAuth } from '../auth.jsx'
import Avatar from '../components/Avatar.jsx'

export default function ProfilePage() {
  const { user, setUser } = useAuth()
  const fileInput = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (user === undefined) return <main className="page muted">載入中…</main>
  if (user === null) {
    return <main className="page"><p className="notice">登入後才能查看個人資料。</p><Link to="/login">前往登入</Link></main>
  }

  // 上傳和移除都會回傳更新後的個人資料
  async function update(request) {
    setBusy(true)
    setError('')
    try {
      setUser(await request())
    } catch (err) {
      if (err.status === 401) setUser(null) // 登入過期
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  function choose(event) {
    const file = event.target.files[0]
    event.target.value = '' // 讓使用者可以再選同一個檔案
    if (file) update(async () => api('/me/avatar', { method: 'PUT', body: await toAvatar(file) }))
  }

  return (
    <main className="page narrow">
      <h1>個人資料</h1>
      <div className="profile-avatar">
        <Avatar src={user.avatar} name={user.username} />
        <div>
          <div className="actions">
            <input ref={fileInput} type="file" accept="image/*" hidden onChange={choose} aria-label="選擇頭像圖片" />
            <button className="primary" disabled={busy} onClick={() => fileInput.current.click()}>
              {busy ? '處理中…' : user.avatar ? '更換頭像' : '上傳頭像'}
            </button>
            {user.avatar && (
              <button disabled={busy} onClick={() => update(() => api('/me/avatar', { method: 'DELETE' }))}>移除</button>
            )}
          </div>
          <p className="muted">會自動裁成正方形，並顯示在你公開的名片上。</p>
        </div>
      </div>
      {error && <p className="notice bad" role="alert">{error}</p>}
      <dl className="info">
        <dt>電子郵件</dt>
        <dd>{user.email}<small className="muted">用來登入，不會公開。</small></dd>
        <dt>名片網址</dt>
        <dd><Link to={`/u/${user.username}`}>/u/{user.username}</Link></dd>
      </dl>
    </main>
  )
}
