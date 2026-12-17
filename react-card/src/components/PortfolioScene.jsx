import { useRef, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { Html, OrbitControls, Float } from '@react-three/drei'

const COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#ef4444', '#8b5cf6']

// 中央的「AI 分身」：會呼吸的球體＋環。之後可換成 GLTF 角色模型。
function Avatar() {
  const ring = useRef()
  const core = useRef()
  useFrame(({ clock }) => {
    const t = clock.getElapsedTime()
    ring.current.rotation.z = t * 0.6
    ring.current.rotation.x = Math.PI / 2.4 + Math.sin(t) * 0.1
    core.current.scale.setScalar(1 + Math.sin(t * 2) * 0.04)
  })
  return (
    <group>
      <mesh ref={core}>
        <icosahedronGeometry args={[0.7, 3]} />
        <meshStandardMaterial color="#a5b4fc" emissive="#4f46e5" emissiveIntensity={0.6} roughness={0.25} metalness={0.3} />
      </mesh>
      <mesh ref={ring}>
        <torusGeometry args={[1.05, 0.03, 16, 96]} />
        <meshStandardMaterial color="#c7d2fe" emissive="#6366f1" emissiveIntensity={0.8} />
      </mesh>
    </group>
  )
}

// 每個名片段落是一個繞著分身的方塊。
function SectionBlock({ section, index, total, active, onSelect }) {
  const ref = useRef()
  const [hover, setHover] = useState(false)
  const angle = (index / total) * Math.PI * 2
  const radius = 2.6
  useFrame((_, delta) => {
    ref.current.rotation.y += delta * (active ? 1.6 : 0.4)
    const target = active ? 1.35 : hover ? 1.15 : 1
    ref.current.scale.lerp({ x: target, y: target, z: target }, 0.15)
  })
  return (
    <Float speed={1.5} floatIntensity={0.6} rotationIntensity={0}>
      <group position={[Math.cos(angle) * radius, Math.sin(index * 1.3) * 0.5, Math.sin(angle) * radius]}>
        <mesh
          ref={ref}
          onClick={(e) => { e.stopPropagation(); onSelect(section.id) }}
          onPointerOver={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = 'pointer' }}
          onPointerOut={() => { setHover(false); document.body.style.cursor = '' }}
        >
          <boxGeometry args={[0.6, 0.6, 0.6]} />
          <meshStandardMaterial
            color={COLORS[index % COLORS.length]}
            emissive={COLORS[index % COLORS.length]}
            emissiveIntensity={active ? 0.7 : 0.15}
            roughness={0.4}
          />
        </mesh>
        <Html center distanceFactor={4} position={[0, 0.62, 0]} style={{ pointerEvents: 'none' }}>
          <div className={`label ${active ? 'on' : ''}`}>{section.title}</div>
        </Html>
      </group>
    </Float>
  )
}

export default function PortfolioScene({ sections, activeId, onSelect }) {
  return (
    <Canvas camera={{ position: [0, 2.2, 6], fov: 50 }} dpr={[1, 2]}>
      <color attach="background" args={['#0f172a']} />
      <ambientLight intensity={0.5} />
      <pointLight position={[4, 5, 4]} intensity={40} />
      <pointLight position={[-4, -2, -3]} intensity={15} color="#38bdf8" />
      <Avatar />
      {sections.map((s, i) => (
        <SectionBlock key={s.id} section={s} index={i} total={sections.length}
          active={s.id === activeId} onSelect={onSelect} />
      ))}
      <gridHelper args={[12, 24, '#334155', '#1e293b']} position={[0, -1.6, 0]} />
      <OrbitControls enablePan={false} minDistance={3.5} maxDistance={10} autoRotate autoRotateSpeed={0.5} />
    </Canvas>
  )
}
