import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { toAvatar } from '../api/avatar.js'
import { api } from '../api/client.js'
import { useAuth } from '../auth.jsx'
import Avatar from '../components/Avatar.jsx'
import UsernameInput from '../components/UsernameInput.jsx'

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
        <dd><UsernameField /></dd>
      </dl>
    </main>
  )
}

// 名片網址：平常顯示連結，按「修改」後變成輸入框
function UsernameField() {
  const { user, setUser } = useAuth()
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(event) {
    event.preventDefault()
    const body = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    setError('')
    try {
      setUser(await api('/auth/username', { method: 'PUT', body }))
      setEditing(false)
    } catch (err) {
      if (err.status === 401) setUser(null) // 登入過期
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  if (!editing) {
    return (
      <span className="username">
        <Link to={`/u/${user.username}`}>/u/{user.username}</Link>
        <button className="link" onClick={() => { setError(''); setEditing(true) }}>修改</button>
      </span>
    )
  }
  return (
    <form className="form" onSubmit={submit}>
      <UsernameInput aria-label="名片網址" defaultValue={user.username} autoFocus />
      <small className="muted">3 到 30 個英文字母、數字，可使用 - 連接。修改後舊網址會失效，之前分享的連結需要重新提供。</small>
      {error && <p className="notice bad" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" disabled={busy} onClick={() => setEditing(false)}>取消</button>
        <button className="primary" disabled={busy}>{busy ? '儲存中…' : '儲存'}</button>
      </div>
    </form>
  )
}
