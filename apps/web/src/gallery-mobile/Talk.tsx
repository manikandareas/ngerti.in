// Hold to talk, slide to a Bot, let go to send. A short tap opens the keyboard instead.
import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import { Mic, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { botOf, bots } from './data'
import { Face, IconButton } from './kit'
import { useApp } from './store'

const spoken = 'Tolong cek kenapa build tadi gagal, lalu kabari aku sebelum jam lima'
// The fan of faces above the thumb: left offset and lift, in px from the button.
const seats = [
  [-138, -96],
  [-80, -176],
  [0, -208],
  [80, -176],
  [138, -96],
]

function Overlay({ aim, choose }: { aim: string | null; choose: (id: string) => void }) {
  const { setTalking } = useApp()
  const [count, setCount] = useState(1)
  const words = spoken.split(' ')

  useEffect(() => {
    const timer = window.setInterval(() => setCount((now) => Math.min(now + 1, 13)), 230)

    return () => window.clearInterval(timer)
  }, [])

  return (
    <motion.div
      role="dialog"
      aria-label="Bicara ke Bot"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="absolute inset-0 z-30 bg-[#17131d] text-white"
    >
      <div className="flex justify-end px-3 pt-[var(--m-top)]">
        <IconButton
          icon={X}
          label="Batal"
          onClick={() => setTalking(false)}
          className="!text-white"
        />
      </div>
      <p
        className="px-7 pt-4 text-[31px] font-medium leading-[1.25] tracking-[-0.015em]"
        aria-live="polite"
      >
        {words.slice(0, count).join(' ')}
        <span className="m-caret" />
      </p>
      <div className="absolute inset-x-0 bottom-[calc(var(--m-bottom)+352px)] text-center text-[17px]">
        <span className="text-white/75">
          {aim ? 'Lepas untuk mengirim ke ' : 'Geser ke Bot, atau lepas untuk '}
        </span>
        <strong className="font-semibold">{botOf(aim ?? 'mochi').name}</strong>
      </div>
      <div className="absolute bottom-[calc(var(--m-bottom)+30px)] left-1/2">
        {bots.map((bot, i) => (
          <motion.button
            key={bot.id}
            type="button"
            data-aim={bot.id}
            aria-label={`Kirim ke ${bot.name}`}
            onClick={() => choose(bot.id)}
            initial={{ x: -34, y: -34, scale: 0.3 }}
            animate={{ x: seats[i][0] - 34, y: seats[i][1] - 34, scale: aim === bot.id ? 1.28 : 1 }}
            transition={{ type: 'spring', stiffness: 380, damping: 26, delay: aim ? 0 : i * 0.025 }}
            className={clsx(
              'absolute rounded-full transition-shadow',
              aim === bot.id && 'shadow-[0_0_0_4px_rgb(var(--color-accent-primary))]',
            )}
          >
            <Face id={bot.id} size={68} live={aim === bot.id} />
          </motion.button>
        ))}
        <span className="m-wave" aria-hidden>
          <i />
          <i />
          <i />
          <i />
          <i />
        </span>
      </div>
    </motion.div>
  )
}

export function Talk() {
  const { os, talking, setTalking, setSheet, say, push, stack, cover } = useApp()
  const [aim, setAim] = useState<string | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const timer = useRef(0)
  const held = useRef(false)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  function send(id: string) {
    setTalking(false)
    setAim(null)
    say(id, spoken)
    push('chat', id)
  }
  function nearest(x: number, y: number) {
    const layer = button.current?.closest('[data-phone]')
    const faces = [...(layer?.querySelectorAll<HTMLElement>('[data-aim]') ?? [])]
    const hit = faces.find((face) => {
      const box = face.getBoundingClientRect()

      return Math.hypot(x - box.x - box.width / 2, y - box.y - box.height / 2) < box.width * 0.85
    })

    return hit?.dataset.aim ?? null
  }

  return (
    <>
      <AnimatePresence>{talking && <Overlay key="talk" aim={aim} choose={send} />}</AnimatePresence>
      {!stack.length && !cover && (
        <button
          ref={button}
          type="button"
          aria-label="Tahan untuk bicara, ketuk untuk menulis"
          data-os={os}
          data-talking={talking}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId)
            held.current = false
            timer.current = window.setTimeout(() => {
              held.current = true
              setTalking(true)
            }, 220)
          }}
          onPointerMove={(event) => {
            if (held.current) setAim(nearest(event.clientX, event.clientY))
          }}
          onPointerUp={() => {
            window.clearTimeout(timer.current)
            if (held.current) send(aim ?? 'mochi')
          }}
          onPointerCancel={() => {
            window.clearTimeout(timer.current)
            if (held.current) setTalking(false)
            held.current = false
            setAim(null)
          }}
          onClick={() => {
            if (held.current) held.current = false
            else if (talking) send('mochi')
            else setSheet({ name: 'compose', id: 'mochi' })
          }}
          onContextMenu={(event) => event.preventDefault()}
          className="m-talk"
        >
          <Mic size={27} strokeWidth={2} aria-hidden />
        </button>
      )}
    </>
  )
}
