import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { streamReply, checkBackend, CHECK_INTERVAL } from '../api/chat.js'

// 語音模式用到 Gemini 的套件，比較大，按下切換按鈕時才下載
const VoicePanel = lazy(() => import('./VoicePanel.jsx'))

const STATUS_LABEL = {
  mock: '模擬模式（未連線至模型服務）',
  checking: '檢查連線中…',
  online: '已連接至模型服務',
  offline: '未連線至模型服務，使用模擬',
  'no-ollama': '未連線至模型服務，使用模擬',
}

export default function ChatPanel({ card, username, onTopic }) {
  const canCheck = Boolean(username) // 離線範例沒有 username，不連後端
  const [messages, setMessages] = useState([
    { role: 'assistant', content: `嗨，我是${card.name}的 AI 分身，可以問我專題、學習經歷或未來規劃的相關問題！` },
  ])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState(canCheck ? 'checking' : 'mock')
  const [voice, setVoice] = useState(false) // true = 語音模式
  const abortRef = useRef(null)
  const listRef = useRef(null)

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
  }, [messages])

  // 打開網頁時先檢查一次，之後每隔 CHECK_INTERVAL 再檢查；離開畫面時停止計時。
  useEffect(() => {
    if (!canCheck) return
    let stopped = false
    let timer
    async function check() {
      const next = await checkBackend()
      if (stopped) return
      setStatus(next)
      timer = setTimeout(check, CHECK_INTERVAL)
    }
    check()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [canCheck])

  function showExhibit(title) {
    const exhibit = card.sections.find((s) => s.title === title)
    if (exhibit) onTopic(exhibit.id)
  }

  async function send(text) {
    const message = text.trim()
    if (!message || busy) return
    const history = messages.slice(-8)
    setInput('')
    setBusy(true)
    setMessages((m) => [...m, { role: 'user', content: message }, { role: 'assistant', content: '', pending: true }])
    const controller = new AbortController()
    abortRef.current = controller
    const update = (content, extra = {}) =>
      setMessages((m) => [...m.slice(0, -1), { role: 'assistant', content, ...extra }])
    try {
      const { answer, source } = await streamReply({
        card, username, message, history, status, signal: controller.signal,
        onToken: (a) => update(a, { pending: true }),
        onTopic: showExhibit, // AI 分身回答前，先把鏡頭移到問題相關的展品
      })
      // 有設定後端卻用了模擬回答時，在訊息下方註明，避免和真正的模型回答混淆。
      const fellBack = source === 'mock' && status !== 'mock'
      update(answer, { simulated: fellBack })
      if (fellBack && canCheck) checkBackend().then(setStatus)
      if (source === 'mock') { // 模擬回答會寫「（關於「展品標題」）」
        const topic = card.sections.find((s) => answer.includes(`「${s.title}」`))
        if (topic) onTopic(topic.id)
      }
    } catch (err) {
      if (err.name === 'AbortError') update('（已停止回覆）')
      else update(`發生錯誤：${err.message}`, { error: true })
    } finally {
      setBusy(false)
      abortRef.current = null
    }
  }

  return (
    <div className="panel chat">
      <header className="chat-head">
        <span className={`badge ${status === 'online' ? 'backend' : 'mock'}`}>{STATUS_LABEL[status]}</span>
        {canCheck && ( // 離線範例沒有後端，不提供語音模式
          <button type="button" className="mode-toggle" aria-pressed={voice} disabled={busy}
            onClick={() => setVoice((v) => !v)}>
            {voice ? '切換文字模式' : '切換語音模式'}
          </button>
        )}
      </header>

      {voice ? (
        <Suspense fallback={<div className="messages muted">語音模式載入中…</div>}>
          <VoicePanel card={card} username={username} onTopic={onTopic} />
        </Suspense>
      ) : (
        <>
          <div className="messages" ref={listRef}>
            {messages.map((m, i) => (
              <div key={i} className={`msg ${m.role} ${m.error ? 'error' : ''}`}>
                {m.content || (m.pending ? <span className="dots"><i /><i /><i /></span> : '')}
                {m.simulated && <div className="muted">（模擬回覆）</div>}
              </div>
            ))}
          </div>

          <div className="examples">
            <span className="muted">範例問題：</span>
            {card.sampleQuestions.map((q) => (
              <button key={q} disabled={busy} onClick={() => send(q)}>{q}</button>
            ))}
          </div>

          <form className="composer" onSubmit={(e) => { e.preventDefault(); send(input) }}>
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              maxLength={1000}
              placeholder="問問我的專題、學習經歷或未來規劃"
            />
            {busy ? (
              <button type="button" onClick={() => abortRef.current?.abort()}>停止</button>
            ) : (
              <button type="submit" disabled={!input.trim()}>送出</button>
            )}
          </form>
        </>
      )}
    </div>
  )
}
