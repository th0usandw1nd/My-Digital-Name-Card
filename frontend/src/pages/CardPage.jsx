import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { api } from '../api/client.js'
import { useAuth } from '../auth.jsx'
import CardEditor from '../components/CardEditor.jsx'
import CardPanel from '../components/CardPanel.jsx'
import ChatPanel from '../components/ChatPanel.jsx'
import { demoCard, prepareCard } from '../data/card.js'

// 左邊名片、右邊聊天。訪客頁、自己的頁面和離線範例共用。
function CardLayout({ card, chatCard, username, top, left }) {
  const [activeId, setActiveId] = useState(0)
  return (
    <div className="card-page">
      {top}
      <div className="layout">
        <section className="col col-left">
          {left || <CardPanel card={card} activeId={activeId} onSelect={setActiveId} />}
        </section>
        <section className="col col-right">
          {chatCard ? (
            <ChatPanel card={chatCard} username={username} onTopic={setActiveId} />
          ) : (
            <div className="panel empty"><p className="muted">名片通過審核並公開後，訪客就能在這裡和你的 AI 分身聊天。</p></div>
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

// ---- 自己的頁面：看到最新草稿，可以編輯和送審 --------------------------------
const STATUS_TEXT = {
  draft: '草稿，尚未送審',
  pending: '審核中',
  approved: '已通過審核',
  rejected: '已退回，請修改後重新送審',
}

function MyCard({ username }) {
  const { setUser } = useAuth()
  const [mine, setMine] = useState(null)
  const [published, setPublished] = useState(null)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function handleError(err) {
    if (err.status === 401) setUser(null) // 登入過期
    setError(err.message)
  }

  useEffect(() => {
    async function load() {
      const data = await api('/me/card')
      if (data.is_public) setPublished(prepareCard(await api(`/cards/${username}`)))
      setMine(data)
    }
    load().catch(handleError)
  }, [username])

  const draft = useMemo(() => mine && prepareCard(mine.content), [mine])

  if (!mine) return error ? <Message text={error} /> : <main className="page muted">載入中…</main>

  async function save(content) {
    setMine(await api('/me/card', { method: 'PUT', body: content }))
    setEditing(false)
    setError('')
  }

  async function submit() {
    setBusy(true)
    try {
      setMine(await api('/me/card/submit', { method: 'POST' }))
      setError('')
    } catch (err) {
      handleError(err)
    } finally {
      setBusy(false)
    }
  }

  const canSubmit = mine.status === 'draft' || mine.status === 'rejected'
  const top = (
    <div className="owner-bar">
      <div>
        <strong>{STATUS_TEXT[mine.status]}</strong>
        <span className="muted">
          {!mine.is_public && '　訪客還看不到這張名片。'}
          {!mine.indexed && draft.sections.length > 0 && '　AI 分身的資料還沒整理好（模型服務未連線），不影響送審，之後會自動補上。'}
          {mine.is_public && mine.status !== 'approved' && '　訪客看到的是上次通過審核的版本。'}
        </span>
        {mine.review_note && <p className="notice bad">管理員的意見：{mine.review_note}</p>}
        {error && <p className="notice bad" role="alert">{error}</p>}
      </div>
      {!editing && (
        <div className="actions">
          <button onClick={() => setEditing(true)}>編輯名片</button>
          {canSubmit && <button className="primary" disabled={busy} onClick={submit}>送出審核</button>}
        </div>
      )}
    </div>
  )

  return (
    <CardLayout card={draft} chatCard={published} username={username} top={top}
      left={editing && <CardEditor content={mine.content} pending={mine.status === 'pending'}
        onSave={save} onCancel={() => setEditing(false)} />} />
  )
}
