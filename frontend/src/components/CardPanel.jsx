import { useState } from 'react'
import { card } from '../data/card.js'
import PortfolioScene from './PortfolioScene.jsx'

export default function CardPanel({ activeId, onSelect }) {
  const [tab, setTab] = useState('scene')
  const active = card.sections.find((s) => s.id === activeId) ?? card.sections[0]

  return (
    <div className="panel">
      <header className="profile">
        <div className="avatar">{card.name.slice(0, 1)}</div>
        <div>
          <h1>{card.name}</h1>
          <p className="muted">{card.school}・{card.goal}</p>
          <div className="tags">
            {card.tags.map((t) => <span key={t} className="tag">{t}</span>)}
          </div>
        </div>
      </header>

      <nav className="tabs">
        <button className={tab === 'scene' ? 'on' : ''} onClick={() => setTab('scene')}>學習歷程 - 三維視圖</button>
        <button className={tab === 'card' ? 'on' : ''} onClick={() => setTab('card')}>個人名片</button>
      </nav>

      {tab === 'scene' ? (
        <>
          <div className="scene">
            <PortfolioScene sections={card.sections} activeId={active.id} onSelect={onSelect} />
            <span className="hint">點擊方塊查看內容</span>
          </div>
          <article className="section-detail">
            <h2>{active.title}</h2>
            <p>{active.body}</p>
          </article>
        </>
      ) : (
        <div className="card-text">
          {card.sections.map((s) => (
            <article key={s.id} className={s.id === active.id ? 'hl' : ''} onClick={() => onSelect(s.id)}>
              <h2>{s.title}</h2>
              <p>{s.body}</p>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}
