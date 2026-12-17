import { useEffect, useState } from 'react'
import { BrowserRouter, Link, Route, Routes, useNavigate } from 'react-router'
import { api } from './api/client.js'
import { AuthProvider, useAuth } from './auth.jsx'
import AdminPage from './pages/AdminPage.jsx'
import CardPage, { DemoPage } from './pages/CardPage.jsx'
import HomePage from './pages/HomePage.jsx'
import LoginPage from './pages/LoginPage.jsx'

function initialDark() {
  const saved = localStorage.getItem('theme')
  if (saved) return saved === 'dark'
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

function TopBar() {
  const { user, setUser } = useAuth()
  const navigate = useNavigate()
  const [dark, setDark] = useState(initialDark)
  const [error, setError] = useState('')

  // dark 一改變，就寫到 <html> 上，並記到瀏覽器裡
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.setItem('theme', dark ? 'dark' : 'light')
  }, [dark])

  async function logout() {
    try {
      await api('/auth/logout', { method: 'POST' })
      setError('')
      setUser(null)
      navigate('/')
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <header className="topbar">
      <Link to="/" className="brand">我的數位名片</Link>
      <nav>
        {error && <span className="error-text">{error}</span>}
        {user?.role === 'admin' && <Link to="/admin">管理名片</Link>}
        {user && <Link to={`/u/${user.username}`}>我的名片</Link>}
        {user && <button className="link" onClick={logout}>登出</button>}
        {user === null && <Link to="/login">登入／註冊</Link>}
        <button className="theme-toggle" onClick={() => setDark(!dark)}
          aria-label={dark ? '切換到亮色' : '切換到暗色'} title={dark ? '切換到亮色' : '切換到暗色'}>
          {dark ? '☀️' : '🌙'}
        </button>
      </nav>
    </header>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <TopBar />
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/u/:username" element={<CardPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/demo" element={<DemoPage />} />
          <Route path="*" element={<main className="page"><h1>找不到這個頁面！</h1><Link to="/">回首頁</Link></main>} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
