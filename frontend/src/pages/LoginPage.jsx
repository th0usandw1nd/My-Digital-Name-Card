import { useState } from 'react'
import { Navigate } from 'react-router'
import { api } from '../api/client.js'
import { useAuth } from '../auth.jsx'

export default function LoginPage() {
  const { user, setUser } = useAuth()
  const [registering, setRegistering] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  if (user) return <Navigate to={`/u/${user.username}`} replace />

  async function submit(event) {
    event.preventDefault()
    const body = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    setError('')
    try {
      setUser(await api(registering ? '/auth/register' : '/auth/login', { method: 'POST', body }))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <main className="page narrow">
      <h1>{registering ? '註冊' : '登入'}</h1>
      <form className="form" onSubmit={submit}>
        {registering && (
          <label>姓名<input name="name" required maxLength={40} autoComplete="name" /></label>
        )}
        <label>
          電子郵件
          <input name="email" type="email" required maxLength={254} autoComplete="username" />
          {registering && <small className="muted">用來登入，不會公開。</small>}
        </label>
        <label>
          密碼
          <input name="password" type="password" required minLength={registering ? 8 : undefined} maxLength={128}
            autoComplete={registering ? 'new-password' : 'current-password'} />
          {registering && <small className="muted">至少 8 個字。</small>}
        </label>
        {registering && (
          <label>
            名片網址
            <input name="username" required minLength={3} maxLength={30} autoComplete="off" autoCapitalize="none"
              pattern="[A-Za-z0-9][A-Za-z0-9\-]*" title="只能使用英文字母、數字和 -" placeholder="例如：xiaoming" />
            <small className="muted">3 到 30 個英文字母、數字或 -。會公開顯示，名片網址是 {location.origin}/u/你填的文字</small>
          </label>
        )}
        {error && <p className="notice bad" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{registering ? '建立帳號' : '登入'}</button>
      </form>
      <button className="link" onClick={() => { setRegistering(!registering); setError('') }}>
        {registering ? '已經有帳號？登入' : '還沒有帳號？註冊'}
      </button>
    </main>
  )
}
