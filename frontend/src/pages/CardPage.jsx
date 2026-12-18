import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { api } from '../api/client.js'
import { useAuth } from '../auth.jsx'
import CardEditor from '../components/CardEditor.jsx'
import CardPanel from '../components/CardPanel.jsx'
import ChatPanel from '../components/ChatPanel.jsx'
import { demoCard, prepareCard } from '../data/card.js'

// 左邊 3D 展廳、右邊聊天。訪客頁、自己的頁面和離線範例共用。
// activeId 是正在看的展品；點展台或 AI 分身提到某件展品時會改變，null 代表沒有選。
function CardLayout({ card, chatCard, username, top, left, emptyHint }) {
  const [activeId, setActiveId] = useState(null)
  return (
    <div className="card-page">
      {top}
      <div className="layout">
        <section className="col col-left">
          {left || <CardPanel card={card} activeId={activeId} onSelect={setActiveId} emptyHint={emptyHint} />}
        </section>
        <section className="col col-right">
          {chatCard ? (
            <ChatPanel card={chatCard} username={username} onTopic={setActiveId} />
          ) : (
            <div className="panel empty"><p className="muted">名片公開後，訪客就能在這裡和你的 AI 分身聊天。</p></div>
          )}
        </section>
      </div>
    </div>
  )
}

export function DemoPage() {
  return (
    <CardLayout card={demoCard} chatCard={demoCard}
      top={<p className="notice">這是離線範例，不需要後端，聊天內容是模擬的。</p>} />
  )
}

export default function CardPage() {
  const { username } = useParams()
  const { user } = useAuth()
  if (user === undefined) return <main className="page muted">載入中…</main>
  const name = username.toLowerCase()
  // key 讓切換到另一張名片時，聊天和編輯內容重新開始
  return user?.username === name ? <MyCard key={name} username={name} /> : <VisitorCard key={name} username={name} />
}

function Message({ text }) {
  return <main className="page"><p className="notice bad">{text}</p><Link to="/">回首頁</Link></main>
}

// ---- 訪客看到的頁面：沒有任何編輯功能 --------------------------------------
function VisitorCard({ username }) {
  const [card, setCard] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api(`/cards/${encodeURIComponent(username)}`).then((c) => setCard(prepareCard(c)), (err) => setError(err.message))
  }, [username])

  if (error) return <Message text={error} />
  if (!card) return <main className="page muted">載入中…</main>
  return <CardLayout card={card} chatCard={card} username={username} />
}

// ---- 自己的頁面：可以編輯，儲存後直接公開 ----------------------------------
function MyCard({ username }) {
  const { user, setUser } = useAuth()
  const [mine, setMine] = useState(null)
  const [editing, setEditing] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api('/me/card').then(setMine, (err) => {
      if (err.status === 401) setUser(null) // 登入過期
      setError(err.message)
    })
  }, [])

  const card = useMemo(() => mine && { ...prepareCard(mine.content), avatar: user.avatar }, [mine, user.avatar])

  if (!mine) return error ? <Message text={error} /> : <main className="page muted">載入中…</main>

  // 儲存失敗時，錯誤訊息由 CardEditor 顯示，並留在編輯畫面
  async function save(content) {
    setMine(await api('/me/card', { method: 'PUT', body: content }))
    setEditing(false)
  }

  const top = (
    <div className="owner-bar">
      <div>
        <strong>{mine.is_public ? '已公開' : '尚未公開'}</strong>
        <span className="muted">
          {!mine.is_public && '　按「編輯名片」填好基本資料並儲存後，訪客就看得到。'}
          {mine.is_public && !mine.indexed && '　AI 分身的資料還沒整理好，有人聊天或你下次儲存時會自動補上。'}
        </span>
      </div>
      {!editing && <div className="actions"><button className="primary" onClick={() => setEditing(true)}>編輯名片</button></div>}
    </div>
  )

  return (
    <CardLayout card={card} chatCard={mine.is_public && card} username={username} top={top}
      emptyHint="還沒有展品。按「編輯名片」新增展品。"
      left={editing && <CardEditor content={mine.content} onSave={save} onCancel={() => setEditing(false)} />} />
  )
}
