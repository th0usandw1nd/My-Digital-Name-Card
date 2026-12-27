// 語音模式的人物：依名片的性別載入 VRM 模型，顯示半身。
// 模型由 VRoid Studio 匯出後壓縮過（src/assets/models/）。
import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm'
import { MathUtils, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import FrameDriver from './FrameDriver.jsx'

const MODELS = {
  female: new URL('../assets/models/female.vrm', import.meta.url).href,
  male: new URL('../assets/models/male.vrm', import.meta.url).href,
}

async function loadModel(url) {
  const loader = new GLTFLoader()
  loader.register((parser) => new VRMLoaderPlugin(parser))
  const { vrm } = (await loader.loadAsync(url)).userData
  VRMUtils.combineSkeletons(vrm.scene) // 減少每個畫面要計算的骨架
  VRMUtils.combineMorphs(vrm)
  vrm.scene.traverse((object) => { object.frustumCulled = false }) // 避免靠近畫面邊緣時整塊消失
  // 模型預設雙手平舉，先把手放下來
  const bone = (name) => vrm.humanoid.getNormalizedBoneNode(name)
  bone('leftUpperArm').rotation.z = -1.25
  bone('rightUpperArm').rotation.z = 1.25
  bone('leftLowerArm').rotation.z = -0.1
  bone('rightLowerArm').rotation.z = 0.1
  vrm.update(0)
  vrm.springBoneManager?.reset() // 頭髮從放下手後的姿勢開始擺動
  return vrm
}

// 眨眼：每 4 秒左右一次，回傳眼睛閉合程度 0～1
function blinkAt(time) {
  const t = (time % 4.2) / 0.18
  return t < 1 ? Math.sin(t * Math.PI) : 0
}

// angle：使用者拖曳出來的角度（弧度），0 是正面
function Character({ url, angle, onReady, onError }) {
  const [vrm, setVrm] = useState(null)
  const camera = useThree((state) => state.camera)
  const reduced = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, [])

  useEffect(() => {
    let current
    let cancelled = false
    loadModel(url).then((loaded) => {
      if (cancelled) return VRMUtils.deepDispose(loaded.scene)
      current = loaded
      setVrm(loaded)
      onReady()
    }).catch((err) => {
      console.warn('無法載入人物模型', err)
      if (!cancelled) onError()
    })
    return () => { // 切回文字模式時釋放顯示卡的記憶體
      cancelled = true
      setVrm(null)
      if (current) VRMUtils.deepDispose(current.scene)
    }
  }, [url])

  // 男女身高不同，依頭的高度決定鏡頭位置，兩個模型的構圖才會一樣
  useEffect(() => {
    if (!vrm) return
    const head = vrm.humanoid.getNormalizedBoneNode('head').getWorldPosition(new Vector3())
    camera.position.set(0, head.y - 0.02, 1.45)
    camera.lookAt(0, head.y - 0.05, 0)
  }, [vrm, camera])

  // 每個畫面的動作。之後的對嘴（expressionManager 的 aa、ih、ou、ee、oh）
  // 和視線跟隨（vrm.lookAt.target）也加在這裡，要在 vrm.update 之前設定。
  useFrame(({ clock }, delta) => {
    if (!vrm) return
    const time = clock.elapsedTime
    vrm.scene.rotation.y = MathUtils.damp(vrm.scene.rotation.y, angle.current, 10, delta)
    if (!reduced) {
      const bone = (name) => vrm.humanoid.getNormalizedBoneNode(name)
      bone('spine').rotation.x = Math.sin(time * 1.6) * 0.012 // 呼吸
      bone('head').rotation.set(Math.sin(time * 0.9) * 0.02, Math.sin(time * 0.5) * 0.04, Math.sin(time * 0.7) * 0.02)
      vrm.expressionManager.setValue('blink', blinkAt(time))
    }
    vrm.update(Math.min(delta, 0.1)) // 切換分頁回來時 delta 很大，頭髮會亂飛
  })

  return vrm && <primitive object={vrm.scene} />
}

export default function VoiceAvatar({ gender, onError }) {
  const [ready, setReady] = useState(false)
  const [turned, setTurned] = useState(false) // 轉過一次後就不再顯示操作提示
  const angle = useRef(0)
  const drag = useRef(null) // 拖曳中的 { id, x }

  function onPointerDown(event) {
    if (event.button !== 0 || drag.current) return
    drag.current = { id: event.pointerId, x: event.clientX }
    event.currentTarget.setPointerCapture(event.pointerId) // 拖到框外也能繼續轉
  }
  function onPointerMove(event) {
    if (drag.current?.id !== event.pointerId) return
    const dx = event.clientX - drag.current.x
    drag.current.x = event.clientX
    angle.current += dx * 0.012 // 拖曳約 260 像素轉半圈
    if (dx) setTurned(true)
  }
  function onPointerEnd(event) {
    if (drag.current?.id === event.pointerId) drag.current = null
  }
  // 點兩下回到正面，走最近的方向，不會把轉過的圈數倒轉回來
  function faceFront() {
    angle.current = Math.round(angle.current / (Math.PI * 2)) * Math.PI * 2
  }

  return (
    <>
      {/* flat：不要套用電影色調，保留 VRoid 原本的動畫風格顏色 */}
      <Canvas flat frameloop="never" dpr={[1, 1.5]} camera={{ fov: 26, near: 0.1, far: 10 }} className="voice-canvas"
        role="img" aria-label="AI 分身的人物模型"
        onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd} onDoubleClick={faceFront}>
        <FrameDriver />
        <directionalLight position={[1, 1.5, 2]} intensity={Math.PI} />
        <Character url={MODELS[gender]} angle={angle} onReady={() => setReady(true)} onError={onError} />
      </Canvas>
      {ready && !turned && <p className="voice-stage-tip muted">左右拖曳可以轉動人物・點兩下回到正面</p>}
      {!ready && <p className="voice-stage-hint muted">人物載入中…</p>}
    </>
  )
}
