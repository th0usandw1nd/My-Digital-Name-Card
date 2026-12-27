// 語音模式：瀏覽器直接和 Gemini Live 對話（聲音進、聲音出）。
//
// 流程：
//   1. 先取得麥克風權限。
//   2. 向我們的後端要一把「臨時金鑰」（POST /api/cards/<username>/voice）。
//      真正的 Gemini 金鑰只放在後端；臨時金鑰只能開一次對話，AI 分身的設定也鎖在後端。
//   3. 用臨時金鑰連上 Gemini Live，之後：
//      麥克風 →（每 0.1 秒一小段 16-bit PCM）→ Gemini
//      Gemini →（24kHz 16-bit PCM 聲音 + 雙方說話的文字稿）→ 喇叭與畫面
//
// startVoice(...) 回傳 { stop() }，呼叫 stop() 就結束對話並關掉麥克風。
import { GoogleGenAI, Modality } from '@google/genai'
import { api } from './client.js'

const OUTPUT_RATE = 24000 // Gemini 回傳的聲音取樣率

// 在背景執行緒把麥克風聲音轉成 16-bit 整數，湊滿 0.1 秒就送回主程式
const RECORDER = `
class Pcm16Recorder extends AudioWorkletProcessor {
  constructor() {
    super()
    this.buffer = new Int16Array(Math.round(sampleRate / 10))
    this.length = 0
  }
  process(inputs) {
    const samples = inputs[0][0]
    if (samples) {
      for (let i = 0; i < samples.length; i += 1) {
        const s = Math.max(-1, Math.min(1, samples[i]))
        this.buffer[this.length++] = s < 0 ? s * 0x8000 : s * 0x7fff
        if (this.length === this.buffer.length) {
          this.port.postMessage(this.buffer.slice().buffer)
          this.length = 0
        }
      }
    }
    return true
  }
}
registerProcessor('pcm16-recorder', Pcm16Recorder)
`

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer)
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(text)
}

function fromBase64(data) {
  const text = atob(data)
  const bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i)
  return new Int16Array(bytes.buffer)
}

// 依序播放收到的聲音片段；被打斷（訪客插話）時全部停掉
function createPlayer(context, onSpeaking) {
  const playing = new Set()
  let nextTime = 0
  return {
    play(base64) {
      const pcm = fromBase64(base64)
      const buffer = context.createBuffer(1, pcm.length, OUTPUT_RATE)
      const channel = buffer.getChannelData(0)
      for (let i = 0; i < pcm.length; i += 1) channel[i] = pcm[i] / 0x8000
      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(context.destination)
      nextTime = Math.max(nextTime, context.currentTime)
      source.start(nextTime)
      nextTime += buffer.duration
      playing.add(source)
      onSpeaking(true)
      source.onended = () => {
        playing.delete(source)
        if (playing.size === 0) onSpeaking(false)
      }
    },
    stop() {
      for (const source of playing) source.stop()
      playing.clear()
      nextTime = 0
      onSpeaking(false)
    },
  }
}

function micError(err) {
  if (!navigator.mediaDevices) return new Error('瀏覽器不允許使用麥克風：網頁必須用 https 或 localhost 開啟')
  if (err.name === 'NotAllowedError') return new Error('沒有麥克風權限，請在瀏覽器網址列旁邊允許使用麥克風')
  if (err.name === 'NotFoundError') return new Error('找不到麥克風')
  return err
}

// callbacks：
//   onUserText(片段)       訪客說的話（逐段送來）
//   onAssistantText(片段)  AI 分身說的話（逐段送來）
//   onTurnEnd()            AI 分身這一輪說完了，或被訪客打斷
//   onSpeaking(true/false) AI 分身是否正在出聲
//   onClose(原因)          對話結束（原因可能是空字串）
export async function startVoice({ username, onUserText, onAssistantText, onTurnEnd, onSpeaking, onClose }) {
  // 聲音元件要在按下按鈕的當下建立，Safari 才允許播放
  const input = new AudioContext()
  const output = new AudioContext({ sampleRate: OUTPUT_RATE })
  let mic
  let session
  let closed = false
  const player = createPlayer(output, onSpeaking)

  function cleanup() {
    if (closed) return
    closed = true
    mic?.getTracks().forEach((track) => track.stop())
    player.stop()
    input.close()
    output.close()
  }

  try {
    try {
      mic = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
    } catch (err) {
      throw micError(err)
    }

    const { token, model } = await api(`/cards/${encodeURIComponent(username)}/voice`, { method: 'POST' })

    const ai = new GoogleGenAI({ apiKey: token, httpOptions: { apiVersion: 'v1alpha' } })
    session = await ai.live.connect({
      model,
      config: { responseModalities: [Modality.AUDIO] }, // 實際設定以後端鎖定的為準
      callbacks: {
        onmessage(message) {
          const content = message.serverContent
          if (!content) return
          if (content.interrupted) { // 訪客開始說話，AI 分身停下來
            player.stop()
            onTurnEnd()
          }
          for (const part of content.modelTurn?.parts ?? []) {
            if (part.inlineData?.data) player.play(part.inlineData.data)
          }
          if (content.inputTranscription?.text) onUserText(content.inputTranscription.text)
          if (content.outputTranscription?.text) onAssistantText(content.outputTranscription.text)
          if (content.turnComplete) onTurnEnd()
        },
        onerror(event) {
          console.warn('Gemini Live 錯誤', event)
        },
        onclose(event) {
          cleanup()
          onClose(event?.code === 1000 ? '' : event?.reason || '')
        },
      },
    })

    // 連上之後才開始送麥克風的聲音
    const blob = new Blob([RECORDER], { type: 'application/javascript' })
    const url = URL.createObjectURL(blob)
    await input.audioWorklet.addModule(url)
    URL.revokeObjectURL(url)
    const recorder = new AudioWorkletNode(input, 'pcm16-recorder')
    const mute = input.createGain() // 接到喇叭才會開始處理，但音量設 0，不會聽到自己的聲音
    mute.gain.value = 0
    input.createMediaStreamSource(mic).connect(recorder).connect(mute).connect(input.destination)
    const mimeType = `audio/pcm;rate=${input.sampleRate}` // Gemini 會自動轉成它要的取樣率
    recorder.port.onmessage = (event) => {
      if (!closed) session.sendRealtimeInput({ audio: { data: toBase64(event.data), mimeType } })
    }
  } catch (err) {
    session?.close()
    cleanup()
    throw err
  }

  return {
    stop() {
      session?.close()
      cleanup()
    },
  }
}
