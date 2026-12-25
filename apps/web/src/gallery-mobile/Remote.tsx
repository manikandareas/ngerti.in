// The computer itself: its screen under a magnifier with the phone as a trackpad, and its shell.
import { Hand, Keyboard, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { computers } from './data'
import { BigButton, Face, IconButton, NavBar } from './kit'
import { useApp } from './store'

const DESK = { w: 640, h: 400 }
const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value))

function Desktop() {
  return (
    <div className="absolute inset-0 overflow-hidden bg-[linear-gradient(165deg,#5b6fb0,#cf8f86)] text-[11px]">
      <div className="flex h-5 items-center gap-3 bg-black/35 px-3 text-white">
        <strong>Browser</strong> File Edit View <span className="ml-auto">14.05</span>
      </div>
      <div className="absolute left-10 top-10 h-[300px] w-[400px] overflow-hidden rounded-lg bg-white text-[#222] shadow-xl">
        <div className="flex h-8 items-center gap-1.5 bg-[#ececf0] px-3">
          <i className="size-2.5 rounded-full bg-[#ff6159]" />
          <i className="size-2.5 rounded-full bg-[#ffbd2e]" />
          <i className="size-2.5 rounded-full bg-[#28c941]" />
          <span className="ml-3 grow rounded bg-white px-2 py-0.5">
            staging.contoh.id/onboarding
          </span>
        </div>
        <div className="p-6">
          <p className="text-[20px] font-bold">Izinkan mikrofon</p>
          <p className="mt-1 w-64 text-[12px] text-[#555]">
            Supaya kamu bisa bicara langsung ke Bot. Bisa diatur lagi nanti.
          </p>
          <div className="mt-5 flex gap-2">
            <span className="rounded-md bg-[#2b2b2b] px-4 py-2 text-white">Izinkan</span>
            <span className="rounded-md bg-[#eee] px-4 py-2">Lewati</span>
          </div>
        </div>
      </div>
      <div className="absolute right-6 top-24 h-[190px] w-[210px] rounded-lg bg-[#16151d] p-3 font-mono text-[10px] leading-relaxed text-[#b6f5d0] shadow-xl">
        $ bun run test
        <br />✓ 41 lolos
        <br />$ bun run dev
        <br />
        siap di :5173
      </div>
    </div>
  )
}

export function Remote({ id }: { id: string }) {
  const { push, notify, awake } = useApp()
  const computer = computers.find((item) => item.id === id) ?? computers[0]
  const [mine, setMine] = useState(false)
  const [near, setNear] = useState(true)
  const [spot, setSpot] = useState({ x: 270, y: 210 })
  const [tap, setTap] = useState(0)
  const [view, setView] = useState({ w: 393, h: 300 })
  const moved = useRef(0)
  const frame = useRef<HTMLDivElement>(null)
  const zoom = near ? 1.45 : view.w / DESK.w
  const on = awake.includes(computer.id)

  useEffect(() => {
    if (frame.current) setView({ w: frame.current.clientWidth, h: frame.current.clientHeight })
  }, [])
  // Until taken over, the Bot moves the pointer by itself.
  useEffect(() => {
    if (mine) return
    const path = [
      [120, 230],
      [190, 232],
      [330, 90],
      [520, 180],
      [270, 210],
    ]
    let step = 0
    const timer = window.setInterval(() => {
      const [x, y] = path[step++ % path.length]

      setSpot({ x, y })
    }, 1700)

    return () => window.clearInterval(timer)
  }, [mine])

  const left = near ? clamp(spot.x * zoom - view.w / 2, DESK.w * zoom - view.w) : 0
  const top = near ? clamp(spot.y * zoom - view.h / 2, DESK.h * zoom - view.h) : 0

  return (
    <div className="m-dark flex h-full flex-col bg-[#16151d]">
      <NavBar
        title={computer.name}
        note={!on ? 'Tidur' : mine ? 'Kamu yang memegang' : 'Aria yang memegang'}
        right={
          <IconButton
            icon={near ? ZoomOut : ZoomIn}
            label={near ? 'Lihat seluruh layar' : 'Perbesar'}
            onClick={() => setNear(!near)}
          />
        }
      />
      <div ref={frame} className="relative h-[300px] shrink-0 overflow-hidden bg-black">
        <div
          className="absolute left-0 origin-top-left transition-transform duration-300 ease-out"
          style={{
            width: DESK.w,
            height: DESK.h,
            top: near ? 0 : (view.h - DESK.h * zoom) / 2,
            transform: `translate(${String(-left)}px, ${String(-top)}px) scale(${String(zoom)})`,
            transitionDuration: mine ? '60ms' : '700ms',
          }}
        >
          <Desktop />
          <span
            className="absolute transition-all"
            style={{ left: spot.x, top: spot.y, transitionDuration: mine ? '40ms' : '700ms' }}
          >
            {tap > 0 && <i key={tap} className="m-tap" />}
            <svg width="20" height="24" viewBox="0 0 10 12" shapeRendering="crispEdges" aria-hidden>
              <path fill="#fff" d="M0 0h1v1h1v1h1v1h1v1h1v1h1v1h1v1h1v2H6v3H3V9H2v1H0z" />
              <path
                fill={mine ? '#2b2b2b' : '#ff826d'}
                d="M1 2h1v1h1v1h1v1h1v1h1v1H5v3H4V8H2v1H1z"
              />
            </svg>
          </span>
        </div>
      </div>
      <div
        role="application"
        aria-label="Trackpad"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          moved.current = 0
        }}
        onPointerMove={(event) => {
          if (!mine || !event.buttons) return
          moved.current += Math.abs(event.movementX) + Math.abs(event.movementY)
          setSpot((now) => ({
            x: clamp(now.x + event.movementX * 1.1, DESK.w - 6),
            y: clamp(now.y + event.movementY * 1.1, DESK.h - 8),
          }))
        }}
        onPointerUp={() => {
          if (mine && moved.current < 6) setTap((now) => now + 1)
        }}
        className="m-pad mx-3 mt-3 grid grow touch-none place-items-center rounded-[26px]"
      >
        {mine ? (
          <p className="pointer-events-none max-w-[250px] text-center text-[15px] leading-relaxed text-[#cfcbe0]">
            Geser untuk menggerakkan, ketuk untuk klik
          </p>
        ) : (
          <div className="grid justify-items-center gap-4 text-center text-[17px] text-white">
            <Face id="aria" size={72} live />
            <p className="max-w-[250px] leading-snug">Aria sedang memeriksa halaman onboarding</p>
          </div>
        )}
      </div>
      <div className="flex gap-2.5 px-3 pb-[calc(var(--m-bottom)+6px)] pt-3">
        <BigButton
          className="grow"
          tone={mine ? 'quiet' : 'primary'}
          disabled={!on}
          onClick={() => {
            setMine(!mine)
            notify(mine ? 'Aria melanjutkan dari sini' : 'Aria berhenti dulu, giliran kamu')
          }}
        >
          <Hand size={20} aria-hidden /> {mine ? 'Kembalikan ke Aria' : 'Ambil alih'}
        </BigButton>
        <IconButton
          icon={Keyboard}
          label="Terminal"
          onClick={() => push('terminal', computer.id)}
          className="!size-[52px] bg-surface-sunken"
        />
      </div>
    </div>
  )
}
