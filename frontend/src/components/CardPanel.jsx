// 名片的左半邊：3D 展廳（或文字版）、基本資料、點選展品後的說明卡。
import { Component, Suspense, lazy, useEffect, useRef, useState } from 'react'
import { imageUrl, youtubeEmbed, youtubeThumb } from '../api/media.js'
import Avatar from './Avatar.jsx'

// 3D 的程式比較大，等需要時才下載
const ExhibitHall = lazy(() => import('./ExhibitHall.jsx'))
const padNumber = (n) => String(n).padStart(2, '0')
const isTouch = () => window.matchMedia('(pointer: coarse)').matches

// 瀏覽器或顯示卡不支援 3D 時，直接顯示文字版
let webglSupport
function canUseWebGL() {
  if (webglSupport === undefined) {
    try {
      const gl = document.createElement('canvas').getContext('webgl2')
      webglSupport = Boolean(gl)
      gl?.getExtension('WEBGL_lose_context')?.loseContext() // 測試完馬上釋放
    } catch {
      webglSupport = false
    }
  }
  return webglSupport
}

// 3D 畫面出錯時改顯示文字版，不會讓整頁變成空白
class HallBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error) {
    console.warn('無法顯示3D 展廳，將顯示純文字', error)
    this.props.onError()
  }
  render() { return this.state.failed ? null : this.props.children }
}

export default function CardPanel({ card, activeId, onSelect, emptyHint = '還沒有展品' }) {
  const panel = useRef()
  const [view, setView] = useState(() => (canUseWebGL() ? 'hall' : 'text'))
  const [full, setFull] = useState(false)
  const [layout, setLayout] = useState('side') // 說明卡放在右邊（side）或下面（sheet）
  const exhibits = card.sections
  const index = exhibits.findIndex((s) => s.id === activeId)
  const active = exhibits[index]

  const select = (i) => onSelect(i >= 0 ? exhibits[i].id : null)
  const step = (delta) => select((index + delta + exhibits.length) % exhibits.length)

  // 依照左半邊的大小決定說明卡的位置
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width } = entry.contentRect
      setLayout(width < 640 ? 'sheet' : 'side')
    })
    observer.observe(panel.current)
    return () => observer.disconnect()
  }, [])

  // Esc 關閉說明卡或全螢幕，左右方向鍵切換展品。正在聊天框打字時不處理。
  useEffect(() => {
    function onKey(event) {
      if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return
      if (event.key === 'Escape') {
        if (active) onSelect(null)
        else if (full) exitFull()
      } else if (active && event.key === 'ArrowRight') step(1)
      else if (active && event.key === 'ArrowLeft') step(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  useEffect(() => {
    const onChange = () => { if (!document.fullscreenElement) setFull(false) }
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  function exitFull() {
    if (document.fullscreenElement) document.exitFullscreen()
    setFull(false)
  }

  function toggleFull() {
    if (full) return exitFull()
    // 先用 CSS 填滿視窗；瀏覽器允許時再切換成真正的全螢幕（iPhone 等不支援的就維持填滿視窗）
    setFull(true)
    panel.current.requestFullscreen?.().catch(() => {})
  }

  return (
    <div ref={panel} className={`panel hall-panel view-${view} ${layout} ${full ? 'full' : ''} ${active ? 'has-active' : ''}`}>
      <header className="hall-head">
        <Avatar src={card.avatar} name={card.name} />
        <div>
          <h1>{card.name}</h1>
          <p className="muted">{[card.school, card.goal].filter(Boolean).join('・')}</p>
          {card.tags.length > 0 && (
            <div className="tags">{card.tags.map((t, i) => <span key={i} className="tag">{t}</span>)}</div>
          )}
        </div>
      </header>

      <div className="hall-tools">
        {canUseWebGL() && (
          <button type="button" onClick={() => setView(view === 'hall' ? 'text' : 'hall')}>
            {view === 'hall' ? '切換至純文字' : '切換至 3D 展廳'}
          </button>
        )}
        <button type="button" onClick={toggleFull}>{full ? '結束全螢幕' : '進入全螢幕'}</button>
      </div>

      {view === 'hall' ? (
        <div className="hall-stage">
          <HallBoundary onError={() => setView('text')}>
            <Suspense fallback={<p className="hall-hint">展廳載入中…</p>}>
              <ExhibitHall exhibits={exhibits} activeIndex={index} onSelect={select} layout={layout} />
            </Suspense>
          </HallBoundary>
          {!active && (
            <p className="hall-hint">
              {exhibits.length === 0 ? emptyHint
                : isTouch() ? '點擊展品查看說明・使用兩指旋轉或縮放' : '點擊展品查看說明・按住拖曳以旋轉展廳・使用滾輪縮放'}
            </p>
          )}
          {active && (
            <ExhibitCard key={active.id} exhibit={active} index={index} total={exhibits.length}
              onClose={() => onSelect(null)} onStep={step} />
          )}
        </div>
      ) : (
        <TextView exhibits={exhibits} activeId={activeId} emptyHint={emptyHint} />
      )}
    </div>
  )
}

// ---- 說明卡 -----------------------------------------------------------------
function ExhibitCard({ exhibit, index, total, onClose, onStep }) {
  return (
    <aside className="exhibit-card" aria-label={`展品說明：${exhibit.title}`}>
      <div className="exhibit-card-head">
        <span className="muted">展品 {index + 1} / {total}</span>
        <button type="button" className="icon" onClick={onClose} aria-label="關閉說明">✕</button>
      </div>
      <div className="exhibit-card-body">
        <h2>{exhibit.title}</h2>
        <ExhibitMedia exhibit={exhibit} />
        <p>{exhibit.body}</p>
      </div>
      {total > 1 && (
        <div className="exhibit-card-foot">
          <button type="button" onClick={() => onStep(-1)}>‹ 上一件</button>
          <button type="button" onClick={() => onStep(1)}>下一件 ›</button>
        </div>
      )}
    </aside>
  )
}

// ---- 文字版 -----------------------------------------------------------------
function TextView({ exhibits, activeId, emptyHint }) {
  const items = useRef({})
  useEffect(() => { // AI 分身提到某件展品時，捲到那裡
    items.current[activeId]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [activeId])
  return (
    <div className="text-view">
      {exhibits.length === 0 && <p className="muted">{emptyHint}</p>}
      {exhibits.map((s, i) => (
        <article key={s.id} ref={(el) => { items.current[s.id] = el }} className={s.id === activeId ? 'hl' : ''}>
          <h2><span className="num">{padNumber(i + 1)}</span>{s.title}</h2>
          <ExhibitMedia exhibit={s} />
          <p>{s.body}</p>
        </article>
      ))}
    </div>
  )
}

// ---- 圖片與影片 -------------------------------------------------------------
function ExhibitMedia({ exhibit }) {
  return (
    <>
      {exhibit.image && (
        <a href={imageUrl(exhibit.image)} target="_blank" rel="noreferrer" className="exhibit-image">
          <img src={imageUrl(exhibit.image)} alt={exhibit.title} loading="lazy" />
        </a>
      )}
      {exhibit.video && <YouTubeVideo id={exhibit.video} title={exhibit.title} />}
    </>
  )
}

// 先顯示封面，按下播放才載入 YouTube 播放器，頁面比較快，也不會先被 YouTube 記錄
function YouTubeVideo({ id, title }) {
  const [playing, setPlaying] = useState(false)
  return (
    <div className="video">
      {playing ? (
        <iframe src={youtubeEmbed(id)} title={title} allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
      ) : (
        <button type="button" onClick={() => setPlaying(true)} aria-label={`播放影片：${title}`}>
          <img src={youtubeThumb(id)} alt="" loading="lazy" />
          <span className="play" aria-hidden="true">▶</span>
        </button>
      )}
    </div>
  )
}
