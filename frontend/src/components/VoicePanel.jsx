// 語音模式：外觀和文字聊天相同，但沒有打字框；按下「開始語音對話」後直接用說的。
// 雙方說的話會即時轉成文字，顯示在對話框裡。
import { useEffect, useRef, useState } from 'react'
import { startVoice } from '../api/voice.js'

const STATE_LABEL = {
  idle: '開始後直接對著麥克風說話',
  connecting: '連線中…',
  listening: '正在聽，請直接說話',
  speaking: 'AI 分身說話中（可以直接插話）',
}

export default function VoicePanel({ card, username, onTopic }) {
  const [messages, setMessages] = useState([
    { role: 'assistant', content: `嗨，我是${card.name}的 AI 分身。按下「開始語音對話」，就可以直接用說的問我問題！` },
  ])
  const [state, setState] = useState('idle')
  const callRef = useRef(null)
  const listRef = useRef(null)
  const answerRef = useRef('') // 這一輪 AI 分身說過的話，用來判斷提到哪件展品
  const shownRef = useRef(null)

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight })
  }, [messages])

  useEffect(() => () => callRef.current?.stop(), []) // 切回文字模式或離開頁面時掛斷

  // 同一個人連續說的片段接在同一個氣泡裡；換人說話或一輪結束後才開新氣泡
  function append(role, text) {
    setMessages((m) => {
      const last = m[m.length - 1]
      if (last?.role === role && last.live) return [...m.slice(0, -1), { ...last, content: last.content + text }]
      return [...m, { role, content: text.trimStart(), live: true }]
    })
  }

  function onAssistantText(text) {
    append('assistant', text)
    answerRef.current += text
    // AI 分身提到某件展品時，把 3D 展廳的鏡頭移過去（每輪只移一次）
    const topic = card.sections.find((s) => answerRef.current.includes(s.title))
    if (topic && shownRef.current !== topic.id) {
      shownRef.current = topic.id
      onTopic(topic.id)
    }
  }

  function onTurnEnd() {
    setMessages((m) => m.map((msg) => (msg.live ? { ...msg, live: false } : msg)))
    answerRef.current = ''
    shownRef.current = null
  }

  async function start() {
    setState('connecting')
    let ended = false // 連上後馬上被 Gemini 關閉時，不要再顯示「正在聽」
    try {
      callRef.current = await startVoice({
        username,
        onUserText: (text) => append('user', text),
        onAssistantText,
        onTurnEnd,
        onSpeaking: (speaking) => setState((s) => (s === 'idle' ? s : speaking ? 'speaking' : 'listening')),
        onClose: (reason) => {
          ended = true
          callRef.current = null
          setState('idle')
          onTurnEnd()
          setMessages((m) => [...m, { role: 'assistant', content: `（語音對話已結束${reason ? `：${reason}` : ''}）`, note: true }])
        },
      })
      if (!ended) setState('listening')
    } catch (err) {
      setState('idle')
      setMessages((m) => [...m, { role: 'assistant', content: `無法開始語音對話：${err.message}`, error: true }])
    }
  }

  function stop() {
    callRef.current?.stop()
    callRef.current = null
    setState('idle')
    onTurnEnd()
  }

  const active = state !== 'idle'
  return (
    <>
      <div className="messages" ref={listRef}>
        {messages.map((m, i) => (
          <div key={i} className={`msg ${m.role} ${m.error ? 'error' : ''} ${m.note ? 'note' : ''}`}>{m.content}</div>
        ))}
      </div>

      {/* 語音模式下範例問題只是參考，按了不會有反應 */}
      <div className="examples">
        <span className="muted">範例問題：</span>
        {card.sampleQuestions.map((q) => (
          <button key={q} type="button" className="static" tabIndex={-1}>{q}</button>
        ))}
      </div>

      <div className="voice-bar">
        <span className={`voice-state ${state}`}>
          {active && <i className="voice-dot" aria-hidden="true" />}
          {STATE_LABEL[state]}
        </span>
        {active ? (
          <button type="button" className="danger" onClick={stop}>結束對話</button>
        ) : (
          <button type="button" onClick={start}>開始語音對話</button>
        )}
      </div>
    </>
  )
}
