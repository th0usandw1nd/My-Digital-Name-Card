// 語音模式的人物：依名片的性別載入 VRM 模型，顯示全身。
// 模型由 VRoid Studio 匯出後壓縮過（src/assets/models/）。
import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm'
import { Box3, MathUtils } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import FrameDriver from './FrameDriver.jsx'

const MODELS = {
  female: new URL('../assets/models/female.vrm', import.meta.url).href,
  male: new URL('../assets/models/male.vrm', import.meta.url).href,
}

// 人物上方留給對話氣泡的空間：畫面高度的 30%，至少 130 像素。
// 要和 styles.css 的 .voice-bubbles 最大高度相同，氣泡才不會蓋到臉。
const topSpace = (height) => Math.min(Math.max(0.3, 130 / height), 0.5)
const BOTTOM = 0.04 // 腳下留白的比例
const WIDTH = 1.1 // 至少要看得到的寬度（公尺），轉動時手才不會超出畫面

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
  const size = useThree((state) => state.size)
  const box = useMemo(() => vrm && new Box3().setFromObject(vrm.scene), [vrm]) // 從腳底到頭頂的範圍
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

  // 依身高和面板大小決定鏡頭的距離與高度，讓全身剛好放進氣泡下方的空間
  useEffect(() => {
    if (!box) return
    const figure = (box.max.y - box.min.y) / (1 - topSpace(size.height) - BOTTOM)
    const height = Math.max(figure, WIDTH * (size.height / size.width)) // 畫面要涵蓋的高度（公尺）
    const y = box.min.y + height * (0.5 - BOTTOM)
    camera.position.set(0, y, height / 2 / Math.tan(MathUtils.degToRad(camera.fov / 2)))
    camera.lookAt(0, y, 0)
  }, [box, camera, size.width, size.height])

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
      <Canvas flat frameloop="never" dpr={[1, 1.5]} camera={{ fov: 20, near: 0.1, far: 30 }} className="voice-canvas"
        role="img" aria-label="AI 分身的人物模型"
        onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd} onDoubleClick={faceFront}>
        <FrameDriver />
        <directionalLight position={[1, 1.5, 2]} intensity={Math.PI} />
        <Character url={MODELS[gender]} angle={angle} onReady={() => setReady(true)} onError={onError} />
      </Canvas>
      {!ready && <p className="voice-stage-hint muted">人物載入中…</p>}
    </>
  )
}
