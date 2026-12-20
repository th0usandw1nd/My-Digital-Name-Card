import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { api } from '../api/client.js'
import Avatar from '../components/Avatar.jsx'

export default function HomePage() {
  const [cards, setCards] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    api('/cards').then(setCards, (err) => setError(err.message))
  }, [])

  return (
    <main className="page">
      <h1>所有名片</h1>
      {error && <p className="notice bad">{error}。<Link to="/demo">先看看離線範例</Link></p>}
      {!cards && !error && <p className="muted">載入中…</p>}
      <div className="card-grid">
        {cards?.map((c) => (
          <Link key={c.username} to={`/u/${c.username}`} className="card-item">
            <Avatar src={c.avatar} name={c.name} />
            <div>
              <h2>{c.name}</h2>
              <p className="muted">{[c.school, c.goal].filter(Boolean).join('・')}</p>
              <div className="tags">{c.tags.map((t, i) => <span key={i} className="tag">{t}</span>)}</div>
            </div>
          </Link>
        ))}
      </div>
    </main>
  )
}
