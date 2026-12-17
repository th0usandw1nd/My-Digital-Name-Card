import { createContext, useContext, useEffect, useState } from 'react'
import { api } from './api/client.js'

// 讓每個頁面都能知道「現在是誰登入」。
// 這只決定畫面要顯示什麼；真正的權限檢查都在後端。
const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined) // undefined＝還在確認，null＝沒登入

  useEffect(() => {
    api('/auth/me').then(setUser, () => setUser(null))
  }, [])

  return <AuthContext.Provider value={{ user, setUser }}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
