import { useState } from 'react'
import { NavLink, useNavigate } from 'react-router'
import { api } from '../api/client.js'
import { useAuth } from '../auth.jsx'
import { BsBoxArrowUpRight } from "react-icons/bs";

// 左側選單。要新增項目時，在 <nav> 裡加一行 NavLink。
export default function Sidebar({ onNavigate }) {
  const { user, setUser } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState('')

  async function logout() {
    try {
      await api('/auth/logout', { method: 'POST' })
      setError('')
      setUser(null)
      navigate('/')
      onNavigate()
    } catch (err) {
      setError(err.message)
    }
  }

  return (
    <aside id="sidebar" className="sidebar">
      <nav aria-label="主選單">
        {user && <NavLink to="/profile" onClick={onNavigate}>個人資料</NavLink>}
        {user && <NavLink to={`/u/${user.username}`} onClick={onNavigate}>我的名片</NavLink>}
        {user?.role === 'admin' && <NavLink to="/admin" onClick={onNavigate}>管理名片</NavLink>}
        {user && <button onClick={logout}>登出</button>}
        {user === null && <NavLink to="/login" onClick={onNavigate}>登入／註冊</NavLink>}
      </nav>
      {error && <p className="notice bad" role="alert">{error}</p>}
      <a className="repo-link" href="https://github.com/th0usandw1nd/My-Digital-Name-Card" target="_blank" rel="noreferrer">GitHub repo <BsBoxArrowUpRight size={11}/></a>
    </aside>
  )
}
