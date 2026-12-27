// 3D 展廳：每件展品是一座展台，排成半圓圍著中間的 AI 分身。
// 點展台時鏡頭會移過去，說明卡由外層的 CardPanel 顯示。
import { useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import {
  CameraControls, CameraControlsImpl, Environment, Lightformer, MeshReflectorMaterial, useCursor,
} from '@react-three/drei'
import { AdditiveBlending, CanvasTexture, Color, DoubleSide, MathUtils, SRGBColorSpace, TextureLoader, Vector3 } from 'three'
import { imageUrl, youtubeThumb } from '../api/media.js'
import FrameDriver from './FrameDriver.jsx'

const COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#ef4444', '#8b5cf6', '#14b8a6']
const BACKGROUND = '#0b1020'
const FONT = '"Noto Sans TC", "Microsoft JhengHei", sans-serif'

// 展台的大小與排列（單位大約是公尺）
const SPACING = 1.75 // 相鄰兩座展台的距離
const PLINTH = { width: 1, height: 0.7, depth: 0.7 }
const FRAME_BOTTOM = PLINTH.height + 0.12
const FRAME_MAX = { width: 1.4, height: 1.25 }
const FRAME_CENTER = FRAME_BOTTOM + 0.6 // 鏡頭對準的高度

// 光束、光暈等小東西放在這一層：鏡頭看得到，但地板的倒影不畫，倒影就不用把整個場景重畫一次
const NO_REFLECTION = 1

const padNumber = (n) => String(n).padStart(2, '0')

// 展台排成半圓。展品越多，半圓越大（展台離中心 2.8～4.6）。
const radiusFor = (total) => MathUtils.clamp(1.2 + total * 0.45, 2.8, 4.6)

// 第 index 座展台的位置。angle 是 0 時在正後方，正數往右邊排。
function standPose(index, total) {
  const radius = radiusFor(total)
  const spread = Math.min(Math.PI * 0.9, ((total - 1) * SPACING) / radius)
  const angle = total > 1 ? -spread / 2 + (spread * index) / (total - 1) : 0
  return { angle, x: Math.sin(angle) * radius, z: -Math.cos(angle) * radius }
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches
const isTouch = () => window.matchMedia('(pointer: coarse)').matches

// ---- 貼圖 ------------------------------------------------------------------
// 載入圖片當作貼圖。回傳 null 代表還在載入或載入失敗。
function usePhoto(url, cropVideoBars) {
  const gl = useThree((state) => state.gl)
  const [photo, setPhoto] = useState(null)
  useEffect(() => {
    setPhoto(null)
    if (!url) return
    let alive = true
    let loaded
    new TextureLoader().setCrossOrigin('anonymous').load(url, (texture) => {
      loaded = texture
      if (!alive) return texture.dispose()
      texture.colorSpace = SRGBColorSpace
      texture.anisotropy = gl.capabilities.getMaxAnisotropy() // 斜著看也清楚
      if (cropVideoBars) { // YouTube 封面上下各有 1/8 的黑邊，只取中間 16:9 的部分
        texture.repeat.set(1, 0.75)
        texture.offset.set(0, 0.125)
      }
      setPhoto(texture)
    }, undefined, () => {}) // 載入失敗時繼續顯示文字海報
    return () => {
      alive = false
      loaded?.dispose()
    }
  }, [url, cropVideoBars, gl])
  return photo
}

// 把中文一個字一個字排進固定寬度，超過行數時用「…」結尾
function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines) {
  const lines = ['']
  for (const ch of text.replace(/\s+/g, ' ').trim()) {
    const last = lines.length - 1
    if (ctx.measureText(lines[last] + ch).width <= maxWidth) lines[last] += ch
    else if (lines.length < maxLines) lines.push(ch.trim())
    else {
      lines[last] = `${lines[last].slice(0, -1)}…`
      break
    }
  }
  lines.forEach((line, i) => ctx.fillText(line, x, y + i * lineHeight))
}

// 沒有圖片的展品：用標題和說明畫一張海報。用瀏覽器的字型畫，所以中文不需要另外下載字型。
function makePoster(title, body, index, color) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 640
  const ctx = canvas.getContext('2d')
  const gradient = ctx.createLinearGradient(0, 0, 512, 640)
  gradient.addColorStop(0, color)
  gradient.addColorStop(1, '#0f172a')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 512, 640)
  ctx.fillStyle = 'rgba(255, 255, 255, .9)'
  ctx.font = `700 96px ${FONT}`
  ctx.fillText(padNumber(index + 1), 40, 120)
  ctx.font = `700 44px ${FONT}`
  wrapText(ctx, title, 40, 210, 432, 58, 3)
  ctx.fillStyle = 'rgba(255, 255, 255, .72)'
  ctx.font = `400 26px ${FONT}`
  wrapText(ctx, body, 40, 420, 432, 40, 5)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}

// 地上的圓形光暈，所有展台共用一張
let glowTexture
function getGlow() {
  if (!glowTexture) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const ctx = canvas.getContext('2d')
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    gradient.addColorStop(0, 'rgba(255, 255, 255, .55)')
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, 128, 128)
    glowTexture = new CanvasTexture(canvas)
  }
  return glowTexture
}

// ---- 聚光燈的光束 -----------------------------------------------------------
// 只是一個半透明的圓錐，不會真的照亮東西，所以每座展台都有一盞也不會變慢。
const beamShader = {
  vertexShader: `
    varying float vHeight;
    varying float vFacing;
    void main() {
      vHeight = uv.y;
      vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
      vFacing = abs(dot(normalize(normalMatrix * normal), normalize(-viewPosition.xyz)));
      gl_Position = projectionMatrix * viewPosition;
    }`,
  fragmentShader: `
    uniform vec3 color;
    uniform float strength;
    varying float vHeight;
    varying float vFacing;
    void main() {
      float alpha = pow(vFacing, 2.0) * smoothstep(0.0, 0.3, vHeight) * mix(0.3, 1.0, vHeight) * strength;
      gl_FragColor = vec4(color, alpha);
    }`,
}

function LightBeam({ strength }) {
  const material = useRef()
  const uniforms = useMemo(() => ({ color: { value: new Color('#fff4d6') }, strength: { value: strength } }), [])
  useFrame((_, delta) => {
    const u = material.current.uniforms.strength
    u.value = MathUtils.damp(u.value, strength, 6, delta)
  })
  return (
    <mesh position={[0, PLINTH.height + 1.8, 0.05]} layers={NO_REFLECTION}>
      <cylinderGeometry args={[0.06, 0.9, 3.6, 32, 1, true]} />
      <shaderMaterial ref={material} args={[beamShader]} uniforms={uniforms} transparent depthWrite={false}
        blending={AdditiveBlending} side={DoubleSide} />
    </mesh>
  )
}

// ---- 標籤：疊在畫布上的 HTML 按鈕 -------------------------------------------
// 每一格畫面都把 3D 位置換算成螢幕位置，再移動按鈕。用 HTML 才能顯示中文，也能用鍵盤選取。
const labelPosition = new Vector3()
function LabelAnchor({ getLabel, position }) {
  const anchor = useRef()
  useFrame(({ camera, size }) => {
    const label = getLabel()
    if (!label) return
    anchor.current.getWorldPosition(labelPosition)
    const distance = labelPosition.distanceTo(camera.position)
    labelPosition.project(camera)
    if (labelPosition.z > 1) { // 在鏡頭後面
      label.style.visibility = 'hidden'
      return
    }
    const scale = MathUtils.clamp(9 / distance, 0.55, 1.1) // 越遠越小
    const x = ((labelPosition.x + 1) / 2) * size.width
    const y = ((1 - labelPosition.y) / 2) * size.height
    label.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${scale})`
    label.style.zIndex = Math.round((1 - labelPosition.z) * 10000)
    label.style.visibility = 'visible'
  })
  return <group ref={anchor} position={position} />
}

// ---- 一座展台 ---------------------------------------------------------------
function Stand({ exhibit, index, total, active, onSelect, getLabel }) {
  const { angle, x, z } = standPose(index, total)
  const color = COLORS[index % COLORS.length]
  const isVideoCover = !exhibit.image && Boolean(exhibit.video)
  const photoUrl = exhibit.image ? imageUrl(exhibit.image) : exhibit.video ? youtubeThumb(exhibit.video) : null
  const photo = usePhoto(photoUrl, isVideoCover)
  const poster = useMemo(() => makePoster(exhibit.title, exhibit.body, index, color),
    [exhibit.title, exhibit.body, index, color])
  useEffect(() => () => poster.dispose(), [poster])

  const aspect = photo ? (isVideoCover ? 16 / 9 : photo.image.width / photo.image.height) : 512 / 640
  const width = Math.min(FRAME_MAX.width, FRAME_MAX.height * aspect)
  const height = width / aspect

  const [hover, setHover] = useState(false)
  useCursor(hover)
  const frame = useRef()
  useFrame((_, delta) => {
    const target = active || hover ? 1.06 : 1
    frame.current.scale.setScalar(MathUtils.damp(frame.current.scale.x, target, 8, delta))
  })

  const select = (event) => {
    event.stopPropagation()
    if (event.delta <= 6) onSelect(index) // 拖曳旋轉時不算點擊
  }

  return (
    <group position={[x, 0, z]} rotation-y={-angle}>
      <mesh position-y={PLINTH.height / 2} onClick={select}>
        <boxGeometry args={[PLINTH.width, PLINTH.height, PLINTH.depth]} />
        <meshStandardMaterial color="#d6dbe4" roughness={0.55} />
      </mesh>
      <mesh position-y={PLINTH.height + 0.006}>
        <boxGeometry args={[PLINTH.width + 0.02, 0.012, PLINTH.depth + 0.02]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={active ? 1.4 : 0.35} />
      </mesh>
      <mesh position={[0, FRAME_BOTTOM - 0.05, -0.12]} layers={NO_REFLECTION}>
        <boxGeometry args={[0.36, 0.1, 0.1]} />
        <meshStandardMaterial color="#1f2937" metalness={0.6} roughness={0.4} />
      </mesh>

      <group ref={frame} position-y={FRAME_BOTTOM + height / 2} rotation-x={-0.08} onClick={select}
        onPointerOver={(e) => { e.stopPropagation(); setHover(true) }} onPointerOut={() => setHover(false)}>
        <mesh position-z={-0.03}>
          <boxGeometry args={[width + 0.08, height + 0.08, 0.05]} />
          <meshStandardMaterial color="#111827" metalness={0.6} roughness={0.35} />
        </mesh>
        <mesh>
          <planeGeometry args={[width, height]} />
          <meshBasicMaterial map={photo || poster} toneMapped={false} />
        </mesh>
        {exhibit.video && (
          <group position={[0, 0, 0.01]}>
            <mesh layers={NO_REFLECTION}>
              <circleGeometry args={[0.13, 32]} />
              <meshBasicMaterial color="#ef4444" toneMapped={false} />
            </mesh>
            <mesh position={[0.015, 0, 0.001]} layers={NO_REFLECTION}>
              <circleGeometry args={[0.06, 3]} />
              <meshBasicMaterial color="#ffffff" toneMapped={false} />
            </mesh>
          </group>
        )}
      </group>

      <LightBeam strength={active ? 0.55 : hover ? 0.35 : 0.16} />
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.004, 0.2]} layers={NO_REFLECTION}>
        <planeGeometry args={[2.6, 2.6]} />
        <meshBasicMaterial map={getGlow()} color={color} transparent opacity={active ? 0.9 : 0.4}
          depthWrite={false} blending={AdditiveBlending} toneMapped={false} />
      </mesh>
      <LabelAnchor getLabel={getLabel} position={[0, PLINTH.height * 0.55, PLINTH.depth / 2 + 0.01]} />
    </group>
  )
}

// ---- 中間的 AI 分身 ----------------------------------------------------------
// 看展品時鏡頭可能會被分身擋住，所以先把分身縮小藏起來，回到全景時再出現。
function AiAvatar({ hidden }) {
  const group = useRef()
  const ring = useRef()
  const core = useRef()
  useFrame(({ clock }, delta) => {
    const scale = MathUtils.damp(group.current.scale.x, hidden ? 0.001 : 1, 6, delta)
    group.current.scale.setScalar(scale)
    group.current.visible = scale > 0.01
    const t = clock.getElapsedTime()
    ring.current.rotation.z = t * 0.6
    ring.current.rotation.x = Math.PI / 2.4 + Math.sin(t) * 0.1
    core.current.scale.setScalar(1 + Math.sin(t * 2) * 0.04)
    core.current.position.y = Math.sin(t * 1.2) * 0.06
    ring.current.position.y = core.current.position.y
  })
  return (
    <group ref={group} position-z={0.8}>
      <mesh position-y={0.08}>
        <cylinderGeometry args={[0.36, 0.42, 0.16, 48]} />
        <meshStandardMaterial color="#1e293b" metalness={0.7} roughness={0.3} />
      </mesh>
      <group position-y={0.72} scale={0.4}>
        <mesh ref={core}>
          <icosahedronGeometry args={[0.7, 3]} />
          <meshStandardMaterial color="#a5b4fc" emissive="#4f46e5" emissiveIntensity={0.7} roughness={0.25} metalness={0.3} />
        </mesh>
        <mesh ref={ring}>
          <torusGeometry args={[1.05, 0.03, 16, 96]} />
          <meshStandardMaterial color="#c7d2fe" emissive="#6366f1" emissiveIntensity={0.9} />
        </mesh>
      </group>
    </group>
  )
}

// ---- 鏡頭 -------------------------------------------------------------------
// 沒有選展品時看全部；選了展品時移到展品前面，並把展品放在說明卡旁邊空出來的地方。
const { ACTION } = CameraControlsImpl
function CameraRig({ total, activeIndex, layout }) {
  const controls = useRef()
  const idle = useRef(0)
  const { size, camera, gl, events } = useThree()
  const reduced = useMemo(reducedMotion, [])

  useEffect(() => { camera.layers.enable(NO_REFLECTION) }, [camera])

  useEffect(() => {
    const c = controls.current
    if (isTouch()) { // 手機：一指滑動用來捲動網頁，兩指才旋轉、縮放
      c.touches.one = ACTION.NONE
      c.touches.two = ACTION.TOUCH_DOLLY_ROTATE
      c.touches.three = ACTION.NONE
      // 鏡頭控制會把畫面設成不能捲動，這裡改回可以上下捲動網頁（和 drei 用同一個元素）
      ;(events.connected || gl.domElement).style.touchAction = 'pan-y'
    }
    const reset = () => { idle.current = 0 }
    c.addEventListener('controlstart', reset)
    return () => c.removeEventListener('controlstart', reset)
  }, [events, gl])

  useEffect(() => {
    const c = controls.current
    const tanV = Math.tan(MathUtils.degToRad(camera.fov / 2))
    const tanH = tanV * (size.width / size.height)
    idle.current = 0
    if (activeIndex < 0) {
      const edge = standPose(0, total)
      const halfWidth = total > 1 ? Math.abs(edge.x) + 0.9 : 1.6
      const distance = MathUtils.clamp(edge.z + (halfWidth * 1.05) / tanH, 6.5, 13)
      const height = 2.4 + distance * (size.width < size.height ? 0.32 : 0.2) // 直的畫面從高一點往下看
      c.setLookAt(0, height, distance, 0, 1.1, -radiusFor(total) * 0.4, !reduced)
      return
    }
    const { angle, x, z } = standPose(activeIndex, total)
    const facing = [-Math.sin(angle), Math.cos(angle)] // 展台面對的方向（x, z）
    const right = [Math.cos(angle), Math.sin(angle)] // 從鏡頭看過去的右手邊
    let distance
    let shiftRight = 0
    let shiftUp = 0
    if (layout === 'side') { // 說明卡在右邊：展品放在畫面左半邊
      distance = FRAME_MAX.width / (0.42 * 2 * tanH)
      shiftRight = 0.2 * 2 * distance * tanH
    } else { // 說明卡在下面：展品放在畫面上半部
      distance = Math.max(FRAME_MAX.width / (0.8 * 2 * tanH), FRAME_MAX.height / (0.38 * 2 * tanV))
      shiftUp = -0.26 * 2 * distance * tanV
    }
    const tx = x + right[0] * shiftRight
    const tz = z + right[1] * shiftRight
    const ty = FRAME_CENTER + shiftUp
    c.setLookAt(tx + facing[0] * distance, ty + 0.25, tz + facing[1] * distance, tx, ty, tz, !reduced)
  }, [activeIndex, total, layout, size.width, size.height, camera, reduced])

  // 沒有人操作時，鏡頭慢慢左右擺動
  useFrame(({ clock }, delta) => {
    idle.current += delta
    if (reduced || activeIndex >= 0 || idle.current < 3) return
    controls.current.rotate(Math.sin(clock.getElapsedTime() * 0.2) * 0.05 * delta, 0, false)
  })

  return (
    <CameraControls ref={controls} makeDefault minDistance={1.5} maxDistance={16} minPolarAngle={0.3}
      maxPolarAngle={Math.PI / 2 - 0.06} truckSpeed={0} smoothTime={0.6} dollySpeed={0.5} />
  )
}

// ---- 整個展廳 ---------------------------------------------------------------
export default function ExhibitHall({ exhibits, activeIndex, onSelect, layout }) {
  const labels = useRef([])
  const mobile = useMemo(isTouch, [])
  return (
    <>
      <Canvas camera={{ position: [0, 3.5, 11], fov: 42 }} dpr={[1, mobile ? 1.25 : 1.5]} frameloop="never"
        onPointerMissed={() => onSelect(-1)}>
        <color attach="background" args={[BACKGROUND]} />
        <fog attach="fog" args={[BACKGROUND, 10, 26]} />
        <ambientLight intensity={0.35} />
        <hemisphereLight args={['#c7d2fe', BACKGROUND, 0.6]} />
        <directionalLight position={[3, 8, 6]} intensity={1.1} />
        <Environment resolution={128}>
          <Lightformer intensity={2} rotation-x={Math.PI / 2} position={[0, 6, -2]} scale={[12, 12, 1]} />
          <Lightformer intensity={1.2} rotation-y={Math.PI / 2} position={[-7, 2, 0]} scale={[12, 2, 1]} />
          <Lightformer intensity={1.2} rotation-y={-Math.PI / 2} position={[7, 2, 0]} scale={[12, 2, 1]} />
        </Environment>

        <AiAvatar hidden={activeIndex >= 0} />
        {exhibits.map((exhibit, i) => (
          <Stand key={exhibit.id} exhibit={exhibit} index={i} total={exhibits.length}
            active={i === activeIndex} onSelect={onSelect} getLabel={() => labels.current[i]} />
        ))}

        <mesh rotation-x={-Math.PI / 2}>
          <planeGeometry args={[60, 60]} />
          <MeshReflectorMaterial resolution={mobile ? 256 : 384} blur={[300, 80]} mixBlur={1} mixStrength={25}
            roughness={1} depthScale={1} minDepthThreshold={0.4} maxDepthThreshold={1.4}
            color="#111827" metalness={0.5} />
        </mesh>
        <FrameDriver wakeKey={activeIndex} />
        <CameraRig total={exhibits.length} activeIndex={activeIndex} layout={layout} />
      </Canvas>

      <div className="labels">
        {exhibits.map((exhibit, i) => (
          <button key={exhibit.id} ref={(el) => { labels.current[i] = el }} type="button"
            className={`label ${i === activeIndex ? 'on' : ''}`} onClick={() => onSelect(i)}>
            <span className="num">{padNumber(i + 1)}</span>{exhibit.title}
          </button>
        ))}
      </div>
    </>
  )
}
