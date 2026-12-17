import { card } from '../data/card.js'

// 唯一的聊天入口。介面固定為：
//   streamReply({ message, history, status, signal, onToken }) => Promise<{ answer, source }>
//   source 是 'backend' 或 'mock'，代表這則回答實際上由誰產生。
// 沒設定 VITE_CHAT_API 時使用前端模擬回覆；設定後改呼叫自己的後端，連不上時自動退回模擬
// （瀏覽器 → 後端（驗證、MySQL、RAG）→ Ollama），瀏覽器不直接連 Ollama。
const API_URL = import.meta.env.VITE_CHAT_API

// 健康檢查網址：/api/chat → /api/health。後端網址不是 /chat 結尾時（例如 PHP）就不檢查。
const HEALTH_URL = /\/chat\/?$/.test(API_URL || '') ? API_URL.replace(/\/chat\/?$/, '/health') : null

export const CHECK_INTERVAL = 10_000 // 每 10 秒檢查一次連線

// 連線狀態：
//   'mock'      沒設定後端，固定使用模擬
//   'checking'  第一次檢查還沒有結果
//   'online'    後端與 Ollama 都正常
//   'offline'   連不上後端
//   'no-ollama' 後端活著，但它連不上 Ollama
export const initialStatus = !API_URL ? 'mock' : HEALTH_URL ? 'checking' : 'online'
export const canCheck = Boolean(HEALTH_URL)

export async function checkBackend() {
  try {
    const response = await fetch(HEALTH_URL, { cache: 'no-store', signal: AbortSignal.timeout(5000) })
    if (!response.ok) return 'offline'
    const { ollama } = await response.json()
    return String(ollama).startsWith('unreachable') ? 'no-ollama' : 'online'
  } catch {
    return 'offline' // 連線失敗、逾時，或回傳的不是 JSON
  }
}

class BackendDownError extends Error {}

export async function streamReply({ status, ...options }) {
  if (status === 'online' || status === 'checking') {
    try {
      return { answer: await backendReply(options), source: 'backend' }
    } catch (err) {
      // 只有「根本沒連上後端」才改用模擬；停止回覆和後端回報的錯誤照常往外丟。
      if (!(err instanceof BackendDownError)) throw err
    }
  }
  return { answer: await mockReply(options), source: 'mock' }
}

// ---- 後端版本 --------------------------------------------------------------
// 預期後端接收 { message, history }，以純文字或 NDJSON（每行 {"delta": "..."}）串流回傳。
async function backendReply({ message, history, signal, onToken }) {
  let response
  try {
    response = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, history }),
      signal,
    })
  } catch (err) {
    if (err.name === 'AbortError') throw err
    throw new BackendDownError('連不上後端')
  }
  // 502～504：proxy 還在，但它後面的後端沒有回應
  if ([502, 503, 504].includes(response.status)) throw new BackendDownError('連不上後端')
  if (!response.ok || !response.body) throw new Error(`後端回傳 HTTP ${response.status}`)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  const isNdjson = (response.headers.get('content-type') || '').includes('ndjson')
  let answer = ''
  let buffer = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    const text = decoder.decode(value, { stream: true })
    if (!isNdjson) {
      answer += text
      onToken?.(answer)
      continue
    }
    buffer += text
    const lines = buffer.split('\n')
    buffer = lines.pop()
    for (const line of lines) {
      if (!line.trim()) continue
      const chunk = JSON.parse(line)
      if (chunk.error) throw new Error(chunk.error)
      answer += chunk.delta ?? chunk.message?.content ?? ''
      onToken?.(answer)
    }
  }
  return answer
}

// ---- 模擬版本（不需要 Ollama）---------------------------------------------
const KEYWORDS = {
  0: ['介紹', '你是誰', '自己', '個性', '興趣', '特質', '名字'],
  1: ['成績', '能力', 'apcs', '多益', '英文', '程式語言', '自學', '專業'],
  2: ['離線', 'ollama', 'ai', '對話系統', '語境', '向量', '檢索', 'rag', 'php'],
  3: ['溫室', '澆水', 'arduino', '物聯網', '負責', '感測器', '科展'],
  4: ['社團', '競賽', '教學長', '比賽', '營隊', '資研社', '資訊研究社'],
  5: ['挫折', '困難', '飄移', '解決', '反思', '失敗', '中位數', '後來'],
  6: ['未來', '規劃', '目標', '大學', '志向', '實習', '計畫'],
}

function bigrams(text) {
  const clean = text.toLowerCase().replace(/[\s，。！？、「」（）,.!?]/g, '')
  const set = new Set()
  for (let i = 0; i < clean.length - 1; i += 1) set.add(clean.slice(i, i + 2))
  return set
}

function pickSection(message) {
  const query = message.toLowerCase()
  const queryGrams = bigrams(message)
  let best = null
  let bestScore = 0
  for (const section of card.sections) {
    let score = (KEYWORDS[section.id] || []).filter((k) => query.includes(k)).length * 3
    for (const gram of bigrams(section.title + section.body)) if (queryGrams.has(gram)) score += 1
    if (score > bestScore) {
      best = section
      bestScore = score
    }
  }
  return bestScore >= 2 ? best : null
}

function composeAnswer(message, history) {
  let section = pickSection(message)
  // 追問（「那」「後來」「這個」）時沿用上一題的主題，模仿 Gradio 版的追問處理。
  if (!section && /^(那|所以|接著|後來|為什麼|怎麼)|這個|那個|剛才/.test(message)) {
    const lastUser = [...history].reverse().find((m) => m.role === 'user')
    if (lastUser) section = pickSection(lastUser.content)
  }
  if (!section) {
    return '我的名片裡還沒寫到這部分。你可以問我的專題、學習經歷、社團活動或未來規劃喔！'
  }
  return `（關於「${section.title}」）\n${section.body}`
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(new DOMException('已停止', 'AbortError'))
    })
  })
}

async function mockReply({ message, history = [], signal, onToken }) {
  const full = composeAnswer(message, history)
  await sleep(350, signal) // 模擬檢索時間
  let answer = ''
  for (const char of full) {
    answer += char
    onToken?.(answer)
    await sleep(18, signal)
  }
  return answer
}
