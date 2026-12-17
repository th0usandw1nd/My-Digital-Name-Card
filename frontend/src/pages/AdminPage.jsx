import { useEffect, useState } from 'react'
import { api } from '../api/client.js'
import { useAuth } from '../auth.jsx'

export default function AdminPage() {
  const { user } = useAuth()
  const [view, setView] = useState('pending')

  if (user === undefined) return <main className="page muted">載入中…</main>
  if (user?.role !== 'admin') return <main className="page"><p className="notice bad">只有管理員可以使用這個頁面。</p></main>

  return (
    <main className="page">
      <h1>審核名片</h1>
      <nav className="tabs">
        <button className={view === 'pending' ? 'on' : ''} onClick={() => setView('pending')}>待審核</button>
        <button className={view === 'public' ? 'on' : ''} onClick={() => setView('public')}>已公開</button>
      </nav>
      <ReviewList key={view} view={view} />
    </main>
  )
}

function ReviewList({ view }) {
  const [cards, setCards] = useState(null)
  const [error, setError] = useState('')

  const load = () => api(`/admin/cards?view=${view}`).then(setCards, (err) => setError(err.message))
  useEffect(() => { load() }, [])

  async function act(card, action, note) {
    setError('')
    try {
      await api(`/admin/cards/${card.id}/${action}`, { method: 'POST', body: { version: card.version, note } })
    } catch (err) {
      setError(err.message)
    }
    await load()
  }

  return (
    <>
      {error && <p className="notice bad" role="alert">{error}</p>}
      {cards?.length === 0 && <p className="muted">目前沒有名片。</p>}
      {cards?.map((c) => <ReviewItem key={`${c.id}-${c.version}`} card={c} view={view} onAction={act} />)}
    </>
  )
}

function ReviewItem({ card, view, onAction }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const { content } = card

  async function run(action) {
    setBusy(true)
    await onAction(card, action, note.trim())
    setBusy(false)
  }

  return (
    <article className="review">
      <h2>{content.name} <span className="muted">@{card.username}</span></h2>
      <p className="muted">
        {[content.school, content.goal].filter(Boolean).join('・')}
        {view === 'pending' && card.is_public && '（修改已公開的名片）'}
      </p>
      <div className="tags">{content.tags.map((t, i) => <span key={i} className="tag">{t}</span>)}</div>
      <details open={view === 'pending'}>
        <summary>名片內容（{content.sections.length} 段）</summary>
        {content.sections.map((s, i) => <section key={i}><h3>{s.title}</h3><p>{s.body}</p></section>)}
      </details>
      <label>
        {view === 'pending' ? '退回原因（退回時必填）' : '下架原因（必填）'}
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
      </label>
      <div className="actions">
        {view === 'pending' ? (
          <>
            <button disabled={busy || !note.trim()} onClick={() => run('reject')}>退回</button>
            <button className="primary" disabled={busy} onClick={() => run('approve')}>通過並公開</button>
          </>
        ) : (
          <button disabled={busy || !note.trim()} onClick={() => run('unpublish')}>下架</button>
        )}
      </div>
    </article>
  )
}
