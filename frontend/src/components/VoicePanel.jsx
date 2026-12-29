// 語音模式：人物佔滿面板（名片有填性別時才顯示），對話氣泡浮在人物上方，沒有打字框。
// 按下「開始語音對話」後直接用說的；AI 分身每次有新的回應，就換掉氣泡裡的文字。
import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { ConverterFactory } from 'opencc-js/core'
import fromCn from 'opencc-js/from/cn'
import toTw from 'opencc-js/to/tw'
import { startVoice } from '../api/voice.js'
import { SceneBoundary, canUseWebGL } from './webgl.jsx'

const VoiceAvatar = lazy(() => import('./VoiceAvatar.jsx'))
const GENDERS = ['female', 'male']

const STATE_LABEL = {
  idle: '開始後請直接對著麥克風說話',
  connecting: '連線中…',
  listening: '正在聽，請直接說話',
  speaking: 'AI 分身說話中',
}

// Gemini 的語音轉文字常常輸出簡體，提示詞也管不到，所以顯示前轉成台灣繁體。
// 只換字、不換詞（用 tw，不用 twp）：twp 會改錯原本正確的繁體，例如「文件」→「檔案」。
// OpenCC 一律用正式的「臺」，再改成網站上慣用的「台」。
const convert = ConverterFactory(fromCn, toTw)
const toTaiwan = (text) => convert(text).replaceAll('臺', '台')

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

  useEffect(() => { // 對話中回應太長時，捲到最新的文字；開頭的招呼語不用捲
    if (callRef.current) bubbleRef.current.scrollTo({ top: bubbleRef.current.scrollHeight })
  }, [reply])

  useEffect(() => () => callRef.current?.stop(), []) // 切回文字模式或離開頁面時掛斷

  // 文字是一小段一小段送來的。每次都把整句重新轉換，被切開的詞（例如「头」「发」）才會轉對
  function onUserText(text) {
    heardRef.current += text
    setHeard(toTaiwan(heardRef.current).trim())
  }

  function onAssistantText(text) {
    answerRef.current += text
    const answer = toTaiwan(answerRef.current)
    setReply(answer.trimStart())
    // AI 分身提到某件展品時，把 3D 展廳的鏡頭移過去（每輪只移一次）。標題也轉換，兩邊的用字才會一致
    const topic = card.sections.find((s) => answer.includes(toTaiwan(s.title)))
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
      <div className={`voice-stage ${showAvatar ? 'with-avatar' : ''}`}>
        {showAvatar && (
          <SceneBoundary onError={() => setAvatarFailed(true)}>
            <Suspense fallback={<p className="voice-stage-hint muted">人物載入中…</p>}>
              <VoiceAvatar gender={card.gender} onError={() => setAvatarFailed(true)} />
            </Suspense>
          </SceneBoundary>
        )}
        <div className="voice-bubbles">
          {heard && <div className="msg user"><span>你說：{heard}</span></div>}
          <div className="msg assistant" aria-live="polite" ref={bubbleRef}>{reply}</div>
          {notice && <div className={`msg ${notice.error ? 'error' : 'note'}`}>{notice.text}</div>}
        </div>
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
