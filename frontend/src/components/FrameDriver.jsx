// 控制 3D 畫面多久重畫一次，展廳和語音模式的人物共用。
// 沒人操作時每秒畫 30 次，操作時每秒最多 60 次；捲到畫面外時完全不畫。
// 使用時 <Canvas> 要設定 frameloop="never"，改由這裡決定何時重畫。
import { useEffect, useRef } from 'react'
import { useThree } from '@react-three/fiber'

const IDLE_FPS = 30
const ACTIVE_FPS = 60
const ACTIVE_MS = 1500 // 操作後維持流暢的時間，讓鏡頭移動和慣性跑完

// wakeKey 改變時（例如選了另一件展品），也會暫時提高更新頻率
export default function FrameDriver({ wakeKey }) {
  const { advance, gl } = useThree()
  const activeUntil = useRef(0)

  useEffect(() => { activeUntil.current = performance.now() + ACTIVE_MS }, [wakeKey])

  useEffect(() => {
    const area = gl.domElement.parentElement
    let visible = true
    let request
    let last = 0
    let time = 0 // 3D 畫面自己的時間（秒），暫停期間不前進
    const wake = () => { activeUntil.current = performance.now() + ACTIVE_MS }
    const onMove = (event) => { if (event.buttons || area.contains(event.target)) wake() }

    function tick(now) {
      request = requestAnimationFrame(tick)
      const fps = now < activeUntil.current ? ACTIVE_FPS : IDLE_FPS
      if (!visible || now - last < 1000 / fps - 3) return // 減 3 毫秒，避免螢幕更新時間的誤差造成跳格
      time += Math.min((now - last) / 1000, 0.1)
      last = now
      advance(time)
    }

    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting })
    observer.observe(area)
    window.addEventListener('pointermove', onMove)
    area.addEventListener('pointerdown', wake)
    area.addEventListener('wheel', wake, { passive: true })
    request = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(request)
      observer.disconnect()
      window.removeEventListener('pointermove', onMove)
      area.removeEventListener('pointerdown', wake)
      area.removeEventListener('wheel', wake)
    }
  }, [advance, gl])

  return null
}
