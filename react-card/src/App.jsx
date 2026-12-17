import { useEffect, useState } from 'react'
import CardPanel from './components/CardPanel.jsx'
import ChatPanel from './components/ChatPanel.jsx'

function initialDark() {
  const saved = localStorage.getItem('theme')
  if (saved) return saved === 'dark'
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export default function App() {
  const [activeId, setActiveId] = useState(0)
  const [dark, setDark] = useState(initialDark)

  // dark 一改變，就寫到 <html> 上，並記到瀏覽器裡
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.setItem('theme', dark ? 'dark' : 'light')
  }, [dark])

  return (
    <div className="layout">
      <button className="theme-toggle" onClick={() => setDark(!dark)}
        title={dark ? '切換到亮色' : '切換到暗色'}>
        {dark ? '☀️' : '🌙'}
      </button>
      <section className="col col-left">
        <CardPanel activeId={activeId} onSelect={setActiveId} />
      </section>
      <section className="col col-right">
        <ChatPanel onTopic={setActiveId} />
      </section>
    </div>
  )
}
