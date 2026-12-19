import { useEffect, useState } from 'react'
import { HashRouter, Link, Route, Routes } from 'react-router'
import { AuthProvider } from './auth.jsx'
import Sidebar from './components/Sidebar.jsx'
import AdminPage from './pages/AdminPage.jsx'
import CardPage, { DemoPage } from './pages/CardPage.jsx'
import HomePage from './pages/HomePage.jsx'
import LoginPage from './pages/LoginPage.jsx'
import ProfilePage from './pages/ProfilePage.jsx'

function initialDark() {
  const saved = localStorage.getItem('theme')
  if (saved) return saved === 'dark'
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

function TopBar({ menuOpen, onMenu }) {
  const [dark, setDark] = useState(initialDark)

  // dark 一改變，就寫到 <html> 上，並記到瀏覽器裡
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.setItem('theme', dark ? 'dark' : 'light')
  }, [dark])

  return (
    <header className="topbar">
      <button className="menu-toggle" onClick={onMenu} aria-expanded={menuOpen} aria-controls="sidebar"
        aria-label={menuOpen ? '收起選單' : '打開選單'} title={menuOpen ? '收起選單' : '打開選單'}>☰</button>
      <Link to="/" className="brand">我的數位名片</Link>
      <button className="theme-toggle" onClick={() => setDark(!dark)}
        aria-label={dark ? '切換到亮色' : '切換到暗色'} title={dark ? '切換到亮色' : '切換到暗色'}>
        {dark ? '☀️' : '🌙'}
      </button>
    </header>
  )
}

// 手機版的側欄會蓋在內容上面，寬度要和 styles.css 的 @media 一致
const isMobile = () => window.matchMedia('(max-width: 900px)').matches

// 每一頁共用的外框：頂部列、側欄，中間放各個頁面
function Layout({ children }) {
  const [menuOpen, setMenuOpen] = useState(() => !isMobile() && localStorage.getItem('sidebar') !== 'closed')

  function toggle() {
    if (!isMobile()) localStorage.setItem('sidebar', menuOpen ? 'closed' : 'open') // 電腦版記住上次的選擇
    setMenuOpen(!menuOpen)
  }
  const closeOnMobile = () => { if (isMobile()) setMenuOpen(false) }

  return (
    <div onKeyDown={(e) => { if (e.key === 'Escape') closeOnMobile() }}>
      <TopBar menuOpen={menuOpen} onMenu={toggle} />
      <div className="shell">
        {menuOpen && <Sidebar onNavigate={closeOnMobile} />}
        {menuOpen && <div className="backdrop" onClick={closeOnMobile} />}
        <div className="content">{children}</div>
      </div>
    </div>
  )
}

export default function App() {
  return (
    // HashRouter：網址長得像 /#/u/ming。GitHub Pages 只能送出固定檔案，
    // 用 # 之後的部分切換頁面，重新整理才不會出現 404。
    <HashRouter>
      <AuthProvider>
        <Layout>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/u/:username" element={<CardPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="/demo" element={<DemoPage />} />
            <Route path="*" element={<main className="page"><h1>找不到這個頁面！</h1><Link to="/">回首頁</Link></main>} />
          </Routes>
        </Layout>
      </AuthProvider>
    </HashRouter>
  )
}
