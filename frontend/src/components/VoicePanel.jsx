// 語音模式：上方是人物（名片有填性別時才顯示），下方是 AI 分身的一個對話氣泡，沒有打字框。
// 按下「開始語音對話」後直接用說的；AI 分身每次有新的回應，就換掉氣泡裡的文字。
import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { startVoice } from '../api/voice.js'
import { SceneBoundary, canUseWebGL } from './webgl.jsx'

const VoiceAvatar = lazy(() => import('./VoiceAvatar.jsx'))
const GENDERS = ['female', 'male']

const STATE_LABEL = {
  idle: '開始後直接對著麥克風說話',
  connecting: '連線中…',
  listening: '正在聽，請直接說話',
  speaking: 'AI 分身說話中（可以直接插話）',
}

export default function VoicePanel({ card, username, onTopic }) {
  const [reply, setReply] = useState(
    `嗨，我是${card.name}的 AI 分身。按下「開始語音對話」，就可以直接用說的問我問題！`)
  const [heard, setHeard] = useState('') // 訪客最近說的一句話，讓人確認有沒有聽錯
  const [notice, setNotice] = useState(null) // { text, error }：對話結束或無法開始的說明
  const [state, setState] = useState('idle')
  const [avatarFailed, setAvatarFailed] = useState(false)
  const callRef = useRef(null)
  const bubbleRef = useRef(null)
  const answerRef = useRef('') // 這一輪 AI 分身說過的話；空的代表下一段文字是新的回應
  const heardRef = useRef('')
  const shownRef = useRef(null)
  const showAvatar = GENDERS.includes(card.gender) && !avatarFailed && canUseWebGL()

  useEffect(() => { // 回應太長時，捲到最新的文字
    bubbleRef.current?.scrollTo({ top: bubbleRef.current.scrollHeight })
  }, [reply, notice])

  useEffect(() => () => callRef.current?.stop(), []) // 切回文字模式或離開頁面時掛斷

  function onUserText(text) {
    heardRef.current += text
    setHeard(heardRef.current.trim())
  }

  function onAssistantText(text) {
    answerRef.current += text
    setReply(answerRef.current.trimStart())
    // AI 分身提到某件展品時，把 3D 展廳的鏡頭移過去（每輪只移一次）
    const topic = card.sections.find((s) => answerRef.current.includes(s.title))
    if (topic && shownRef.current !== topic.id) {
      shownRef.current = topic.id
      onTopic(topic.id)
    }
  }

  // 只清掉紀錄，畫面上的文字會留到下一次回應
  function onTurnEnd() {
    answerRef.current = ''
    heardRef.current = ''
    shownRef.current = null
  }

  async function start() {
    setState('connecting')
    setNotice(null)
    setHeard('')
    let ended = false // 連上後馬上被 Gemini 關閉時，不要再顯示「正在聽」
    try {
      callRef.current = await startVoice({
        username,
        onUserText,
        onAssistantText,
        onTurnEnd,
        onSpeaking: (speaking) => setState((s) => (s === 'idle' ? s : speaking ? 'speaking' : 'listening')),
        onClose: (reason) => {
          ended = true
          callRef.current = null
          setState('idle')
          onTurnEnd()
          setNotice({ text: `（語音對話已結束${reason ? `：${reason}` : ''}）` })
        },
      })
      if (!ended) setState('listening')
    } catch (err) {
      setState('idle')
      setNotice({ text: `無法開始語音對話：${err.message}`, error: true })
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
      {showAvatar && (
        <div className="voice-stage">
          <SceneBoundary onError={() => setAvatarFailed(true)}>
            <Suspense fallback={<p className="voice-stage-hint muted">人物載入中…</p>}>
              <VoiceAvatar gender={card.gender} onError={() => setAvatarFailed(true)} />
            </Suspense>
          </SceneBoundary>
        </div>
      )}
      <div className={`messages ${showAvatar ? 'with-avatar' : ''}`} ref={bubbleRef}>
        {heard && <p className="voice-heard muted">你說：{heard}</p>}
        <div className="msg assistant" aria-live="polite">{reply}</div>
        {notice && <div className={`msg ${notice.error ? 'error' : 'note'}`}>{notice.text}</div>}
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
