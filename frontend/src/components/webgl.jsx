// 3D 展廳（CardPanel.jsx）和語音模式的人物（VoicePanel.jsx）共用：檢查 3D 支援、處理 3D 畫面出錯。
import { Component } from 'react'

let webglSupport
export function canUseWebGL() {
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

// 3D 畫面出錯時通知外層改用其他顯示方式，不會讓整頁變成空白
export class SceneBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch(error) {
    console.warn('無法顯示 3D 畫面', error)
    this.props.onError()
  }
  render() { return this.state.failed ? null : this.props.children }
}
