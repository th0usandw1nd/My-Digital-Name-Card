// 語音模式的人物：依名片的性別載入 VRM 模型，顯示大腿以上。
// 模型由 VRoid Studio 匯出後壓縮過（src/assets/models/）。
import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm'
import { VRMAnimationLoaderPlugin, createVRMAnimationClip } from '@pixiv/three-vrm-animation'
import { AnimationMixer, Box3, Euler, MathUtils, Object3D, Quaternion, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import FrameDriver from './FrameDriver.jsx'

const MODELS = {
  female: new URL('../assets/models/female.vrm', import.meta.url).href,
  male: new URL('../assets/models/male.vrm', import.meta.url).href,
}

// 人物的動作（VRMA 格式）。要新增時，把檔案放進 src/assets/animations/，再加一行。
const ANIMATIONS = {
  idle: new URL('../assets/animations/idle_loop.vrma', import.meta.url).href, // 閒置，約 10 秒循環一次
}

// 人物上方留給對話氣泡的空間：畫面高度的 30%，至少 130 像素。
// 要和 styles.css 的 .voice-bubbles 最大高度相同，氣泡才不會蓋到臉。
const topSpace = (height) => Math.min(Math.max(0.3, 130 / height), 0.5)
const THIGH = 0.5 // 畫面下緣切在大腿的哪裡：0 是髖部，1 是膝蓋
const WIDTH = 0.8 // 至少要看得到的寬度（公尺），面板很窄時手才不會超出畫面

// 播放閒置動作，回傳的 mixer 要在每個畫面更新
function playIdle(vrm, animation) {
  const clip = createVRMAnimationClip(animation, vrm)
  // 這個動畫的人物站在中心左邊約 15 公分，把左右位移（x）移回中間
  const { values } = clip.tracks.find((track) => track.name.endsWith('.position'))
  const xs = values.filter((_, i) => i % 3 === 0)
  const center = (Math.min(...xs) + Math.max(...xs)) / 2
  for (let i = 0; i < values.length; i += 3) values[i] -= center
  const mixer = new AnimationMixer(vrm.scene)
  mixer.clipAction(clip).play()
  mixer.update(0) // 先擺好第一格的姿勢，避免載入時閃過雙手平舉
  return mixer
}

// 手指微彎動畫。
// 每根手指從根部到指尖三個關節的彎曲角度（弧度），越靠近小指彎得越多。
const FINGERS = {
  Index: [0.25, 0.35, 0.2],
  Middle: [0.35, 0.45, 0.25],
  Ring: [0.42, 0.5, 0.3],
  Little: [0.48, 0.5, 0.3],
}
const JOINTS = ['Proximal', 'Intermediate', 'Distal']

function relaxHands(vrm) {
  const bone = (name) => vrm.humanoid.getNormalizedBoneNode(name)
  for (const [side, sign] of [['left', -1], ['right', 1]]) { // 左右手的彎曲方向相反
    for (const [finger, angles] of Object.entries(FINGERS)) {
      JOINTS.forEach((joint, i) => { bone(side + finger + joint).rotation.z = sign * angles[i] })
    }
    bone(`${side}ThumbProximal`).rotation.y = -sign * 0.25 // 拇指往食指靠攏
    bone(`${side}ThumbDistal`).rotation.y = -sign * 0.2
  }
}

async function loadModel(url) {
  const loader = new GLTFLoader()
  loader.register((parser) => new VRMLoaderPlugin(parser))
  loader.register((parser) => new VRMAnimationLoaderPlugin(parser))
  const [model, idle] = await Promise.all([loader.loadAsync(url), loader.loadAsync(ANIMATIONS.idle)])
  const { vrm } = model.userData
  VRMUtils.combineSkeletons(vrm.scene) // 減少每個畫面要計算的骨架
  VRMUtils.combineMorphs(vrm)
  vrm.scene.traverse((object) => { object.frustumCulled = false }) // 避免靠近畫面邊緣時整塊消失
  const mixer = playIdle(vrm, idle.userData.vrmAnimations[0])
  relaxHands(vrm)
  vrm.update(0)
  vrm.springBoneManager?.reset() // 頭髮從放下手後的姿勢開始擺動
  vrm.lookAt.target = new Object3D() // 眼睛會自動看向這個點，位置在 useFrame 裡更新
  const head = vrm.humanoid.getNormalizedBoneNode('head')
  return { vrm, mixer, head, headPose: head.quaternion.clone() }
}

// 眨眼：每 4 秒左右一次，回傳眼睛閉合程度 0～1
function blinkAt(time) {
  const t = (time % 4.2) / 0.18
  return t < 1 ? Math.sin(t * Math.PI) : 0
}

// 視線跟隨滑鼠：眼睛看向滑鼠，頭也跟著轉一點
const GAZE_DISTANCE = 0.6 // 想像滑鼠在臉前方幾公尺，越小轉得越多
const HEAD_TURN = 0.4 // 頭轉動的比例，0 是只動眼睛
const HEAD_LIMIT = 0.5 // 頭最多轉幾弧度，約 29 度

// 記住滑鼠在瀏覽器視窗裡的位置；離開頁面或使用觸控時是 null
function useMouse() {
  const mouse = useRef(null)
  useEffect(() => {
    const page = document.documentElement
    const onMove = (event) => { mouse.current = event.pointerType === 'mouse' ? { x: event.clientX, y: event.clientY } : null }
    // const onLeave = () => { mouse.current = null }
    window.addEventListener('pointermove', onMove)
    // page.addEventListener('pointerleave', onLeave)
    return () => {
      window.removeEventListener('pointermove', onMove)
      // page.removeEventListener('pointerleave', onLeave)
    }
  }, [])
  return mouse
}

// 人物該看哪裡（3D 座標）：把滑鼠位置從像素換算成公尺；沒有滑鼠時看向鏡頭
function gazePoint(mouse, face, camera, canvas) {
  if (!mouse) return camera.position
  const box = canvas.getBoundingClientRect()
  const meters = 2 * camera.position.z * Math.tan(MathUtils.degToRad(camera.fov / 2)) / box.height // 每像素幾公尺
  return new Vector3(
    camera.position.x + (mouse.x - box.left - box.width / 2) * meters,
    camera.position.y - (mouse.y - box.top - box.height / 2) * meters, // 螢幕的 y 往下，3D 的 y 往上
    face.z + GAZE_DISTANCE,
  )
}

// 頭要轉多少，才會稍微面向 point
function headTurn(point, face) {
  const { x, y, z } = point.clone().sub(face)
  const limit = (angle) => MathUtils.clamp(angle * HEAD_TURN, -HEAD_LIMIT, HEAD_LIMIT)
  return new Quaternion().setFromEuler(new Euler(limit(-Math.atan2(y, Math.hypot(x, z))), limit(Math.atan2(x, z)), 0, 'YXZ'))
}

// 畫面要拍到的範圍（公尺）：下緣在大腿，上緣在頭頂
function framing(vrm) {
  const heightOf = (name) => vrm.humanoid.getNormalizedBoneNode(name).getWorldPosition(new Vector3()).y
  return {
    bottom: MathUtils.lerp(heightOf('leftUpperLeg'), heightOf('leftLowerLeg'), THIGH),
    top: new Box3().setFromObject(vrm.scene).max.y,
  }
}

function Character({ url, onReady, onError }) {
  const [model, setModel] = useState(null) // { vrm, mixer, head, headPose }
  const vrm = model?.vrm
  const camera = useThree((state) => state.camera)
  const size = useThree((state) => state.size)
  const canvas = useThree((state) => state.gl.domElement)
  const mouse = useMouse()
  const frame = useMemo(() => vrm && framing(vrm), [vrm])
  const reduced = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, [])

  useEffect(() => {
    let current
    let cancelled = false
    loadModel(url).then((loaded) => {
      if (cancelled) return VRMUtils.deepDispose(loaded.vrm.scene)
      current = loaded.vrm
      setModel(loaded)
      onReady()
    }).catch((err) => {
      console.warn('無法載入人物模型', err)
      if (!cancelled) onError()
    })
    return () => { // 切回文字模式時釋放顯示卡的記憶體
      cancelled = true
      setModel(null)
      if (current) VRMUtils.deepDispose(current.scene)
    }
  }, [url])

  // 依身高和面板大小決定鏡頭的距離與高度：下緣固定在大腿，頭頂在氣泡下方
  useEffect(() => {
    if (!frame) return
    const figure = (frame.top - frame.bottom) / (1 - topSpace(size.height))
    const height = Math.max(figure, WIDTH * (size.height / size.width)) // 畫面要涵蓋的高度（公尺）
    const y = frame.bottom + height / 2 // 畫面中心的高度
    camera.position.set(0, y, height / 2 / Math.tan(MathUtils.degToRad(camera.fov / 2)))
    camera.lookAt(0, y, 0)
  }, [frame, camera, size.width, size.height])

  // 每個畫面的動作。之後的對嘴（expressionManager 的 aa、ih、ou、ee、oh）
  // 也加在這裡，要在 vrm.update 之前設定。
  useFrame(({ clock }, delta) => {
    if (!vrm) return
    const { mixer, head, headPose } = model
    const target = vrm.lookAt.target.position
    const face = head.getWorldPosition(new Vector3())
    target.lerp(gazePoint(mouse.current, face, camera, canvas), 1 - Math.exp(-8 * delta)) // 平順地移過去
    if (!reduced) {
      head.quaternion.copy(headPose) // 先還原成動畫的姿勢，轉動的角度才不會一直累加
      mixer.update(Math.min(delta, 0.1)) // 身體的動作，眨眼仍由程式控制
      headPose.copy(head.quaternion)
      head.quaternion.premultiply(headTurn(target, face))
      vrm.expressionManager.setValue('blink', blinkAt(clock.elapsedTime))
    }
    vrm.update(Math.min(delta, 0.1)) // 切換分頁回來時 delta 很大，頭髮會亂飛
  })

  return vrm && <primitive object={vrm.scene} />
}

export default function VoiceAvatar({ gender, onError }) {
  const [ready, setReady] = useState(false)

  return (
    <>
      {/* flat：不要套用電影色調，保留 VRoid 原本的動畫風格顏色 */}
      <Canvas flat frameloop="never" dpr={[1, 1.5]} camera={{ fov: 20, near: 0.1, far: 30 }} className="voice-canvas"
        role="img" aria-label="AI 分身的人物模型">
        <FrameDriver />
        <directionalLight position={[1, 1.5, 2]} intensity={Math.PI} />
        <Character url={MODELS[gender]} onReady={() => setReady(true)} onError={onError} />
      </Canvas>
      {!ready && <p className="voice-stage-hint muted">人物載入中…</p>}
    </>
  )
}
