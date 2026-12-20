import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../api/client.js'
import { imageUrl, youtubeThumb } from '../api/media.js'
import { useAuth } from '../auth.jsx'

export default function AdminPage() {
  const { user } = useAuth()
  if (user === undefined) return <main className="page muted">載入中…</main>
  if (user?.role !== 'admin') return <main className="page"><p className="notice bad">發生錯誤。</p></main>
  return <CardList />
}

function CardList() {
  const [cards, setCards] = useState(null)
  const [error, setError] = useState('')

  const load = () => api('/admin/cards').then(setCards, (err) => setError(err.message))
  useEffect(() => { load() }, [])

  async function remove(username) {
    setError('')
    try {
      await api(`/admin/cards/${encodeURIComponent(username)}`, { method: 'DELETE' })
    } catch (err) {
      setError(err.message)
    }
    await load()
  }

  return (
    <main className="page">
      <h1>管理名片{cards && `（${cards.length}）`}</h1>
      {error && <p className="notice bad" role="alert">{error}</p>}
      {cards?.length === 0 && <p className="muted">目前沒有名片。</p>}
      {cards?.map((c) => <CardItem key={c.username} card={c} onDelete={remove} />)}
    </main>
  )
}

function CardItem({ card, onDelete }) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const { content, username } = card
  const sections = content.sections.filter((s) => s.body.trim())

  async function confirmDelete() {
    setBusy(true)
    await onDelete(username)
    setBusy(false)
    setConfirming(false)
  }

  return (
    <article className="admin-card">
      <h2>{content.name || '（未填姓名）'} <span className="muted">@{username}</span></h2>
      <p className="muted">
        {card.is_public ? <Link to={`/u/${username}`}>查看名片頁</Link> : '此名片還沒有內容'}
        ・最後更新：{new Date(card.updated_at * 1000).toLocaleString('zh-TW')}
      </p>
      {sections.length > 0 && (
        <details>
          <summary>展品（{sections.length} 件）</summary>
          {sections.map((s, i) => (
            <section key={i}>
              <h3>{s.title}</h3>
              {s.image && <img className="media-preview" src={imageUrl(s.image)} alt="" loading="lazy" />}
              {s.video && <VideoLink id={s.video} />}
              <p>{s.body}</p>
            </section>
          ))}
        </details>
      )}
      <div className="actions">
        {confirming ? (
          <>
            <span>確定刪除「{content.name || username}」的名片？此動作無法復原。</span>
            <button disabled={busy} onClick={() => setConfirming(false)}>取消</button>
            <button className="danger" disabled={busy} onClick={confirmDelete}>確定</button>
          </>
        ) : (
          <button onClick={() => setConfirming(true)}>刪除名片</button>
        )}
      </div>
    </article>
  )
}

// 展品影片：顯示縮圖和完整網址，兩個都能點開 YouTube
function VideoLink({ id }) {
  const url = `https://www.youtube.com/watch?v=${id}`
  return (
    <div className="admin-video">
      <a href={url} target="_blank" rel="noreferrer">
        <img className="media-preview" src={youtubeThumb(id)} alt="YouTube 影片縮圖" loading="lazy" />
      </a>
      <a href={url} target="_blank" rel="noreferrer">{url}</a>
    </div>
  )
}
