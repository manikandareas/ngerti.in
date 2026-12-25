// Everything that waits on a person, one card at a time, decided with one thumb.
import { AnimatePresence, motion, useMotionValue, useTransform } from 'framer-motion'
import { Check, Clock, Fingerprint, KeyRound, ScanFace, Terminal, X } from 'lucide-react'
import { useState } from 'react'

import { botOf } from './data'
import { HoldButton } from './gestures'
import { BigButton, Face, IconButton } from './kit'
import { useApp } from './store'

import type { Decision } from './data'

const swipeable = (item: Decision) => item.kind === 'command' || item.kind === 'plan'

function Body({ item }: { item: Decision }) {
  const { decide, online } = useApp()

  if (item.options)
    return (
      <div className="mt-6 space-y-2.5">
        {item.options.map((option) => (
          <button
            key={option}
            type="button"
            disabled={!online}
            onClick={() => decide(item.id, `Dijawab: ${option}`)}
            className="m-press min-h-[54px] w-full rounded-[16px] bg-surface-sunken px-4 text-left text-[17px] font-medium text-primary disabled:opacity-50"
          >
            {option}
          </button>
        ))}
      </div>
    )
  if (item.steps)
    return (
      <ol className="mt-6 space-y-3">
        {item.steps.map((step, i) => (
          <li key={step} className="flex gap-3 text-[17px] leading-snug text-primary">
            <span className="w-4 shrink-0 tabular-nums text-tertiary">{i + 1}</span>
            {step}
          </li>
        ))}
      </ol>
    )
  if (item.command)
    return (
      <div className="mt-6 flex gap-3 rounded-[16px] bg-[#16151d] p-4 text-[#f3f1ff]">
        <Terminal size={18} className="mt-0.5 shrink-0 opacity-60" aria-hidden />
        <code className="break-words font-mono text-[15px] leading-relaxed">{item.command}</code>
      </div>
    )

  return (
    <div className="mt-6 flex items-center gap-3.5 rounded-[16px] bg-surface-sunken p-4">
      <img src="/hetzner.svg" alt="" className="size-9" />
      <span className="grow">
        <span className="block text-[17px] font-medium text-primary">studio@contoh.id</span>
        <span className="block text-[15px] text-tertiary">Tersimpan di MacBook Andra</span>
      </span>
      <KeyRound size={20} className="text-tertiary" aria-hidden />
    </div>
  )
}

function Card({
  item,
  depth,
  swiped,
}: {
  item: Decision
  depth: number
  swiped: (way: number) => void
}) {
  const { decide, notify, online } = useApp()
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const rotate = useTransform(x, [-240, 240], [-9, 9])
  const yes = useTransform(x, [30, 120], [0, 1])
  const no = useTransform(x, [-120, -30], [1, 0])
  const later = useTransform(y, [-130, -40], [1, 0])
  const bot = botOf(item.bot)

  function release(dx: number, dy: number) {
    if (!online) return
    if (dy < -130 && Math.abs(dx) < 110) {
      swiped(0)
      decide(item.id, 'Ditunda 1 jam')
    } else if (dx < -120) {
      swiped(-1)
      decide(item.id, item.kind === 'question' ? 'Ditutup tanpa jawaban' : 'Ditolak')
    } else if (dx > 120) {
      if (!swipeable(item)) return notify('Yang ini perlu dijawab dengan tombol.')
      swiped(1)
      decide(item.id, 'Diizinkan sekali')
    }
  }

  return (
    <motion.article
      drag={depth === 0}
      dragConstraints={{ left: 0, right: 0, top: 0, bottom: 0 }}
      dragElastic={0.85}
      style={{ x, y, rotate, zIndex: 5 - depth }}
      initial={{ scale: 0.9, y: 40 }}
      animate={{ scale: 1 - depth * 0.05, y: depth * 22 }}
      exit="gone"
      variants={{
        gone: (way: number) => ({
          x: way * 520,
          y: way ? 0 : -760,
          rotate: way * 16,
          transition: { duration: 0.32, ease: [0.22, 1, 0.36, 1] },
        }),
      }}
      onDragEnd={(_, { offset }) => release(offset.x, offset.y)}
      aria-hidden={depth > 0}
      className="m-card absolute inset-0 flex touch-none flex-col rounded-[28px] bg-surface-raised p-6"
    >
      <motion.span style={{ opacity: yes }} className="m-stamp right-5 bg-status-success">
        {swipeable(item) ? 'Izinkan' : 'Pakai tombol'}
      </motion.span>
      <motion.span style={{ opacity: no }} className="m-stamp left-5 bg-status-danger">
        Tolak
      </motion.span>
      <motion.span
        style={{ opacity: later }}
        className="m-stamp bottom-5 left-1/2 top-auto -translate-x-1/2 bg-action-primary"
      >
        Tunda 1 jam
      </motion.span>
      <div className="flex items-center gap-3">
        <Face id={item.bot} size={56} live={depth === 0} />
        <div className="min-w-0">
          <p className="text-[17px] font-semibold text-primary">{bot.name}</p>
          <p className="truncate text-[15px] text-tertiary">{item.where}</p>
        </div>
      </div>
      <h2 className="mt-6 text-balance text-[27px] font-semibold leading-[1.18] tracking-[-0.015em] text-primary">
        {item.title}
      </h2>
      <p className="mt-2.5 text-[17px] leading-relaxed text-secondary">{item.detail}</p>
      <Body item={item} />
    </motion.article>
  )
}

function Actions({ item, swiped }: { item: Decision; swiped: (way: number) => void }) {
  const { decide, os, online } = useApp()
  const Biometric = os === 'ios' ? ScanFace : Fingerprint
  const act = (way: number, verdict: string) => {
    swiped(way)
    decide(item.id, verdict)
  }

  if (!online)
    return (
      <p className="min-h-[52px] text-center text-[15px] leading-relaxed text-secondary">
        Kamu sedang offline. Kartu tetap di sini, dan baru bisa diputuskan setelah tersambung lagi.
      </p>
    )
  if (item.kind === 'question')
    return (
      <BigButton tone="quiet" className="w-full" onClick={() => act(0, 'Ditunda 1 jam')}>
        <Clock size={20} aria-hidden /> Tunda 1 jam
      </BigButton>
    )

  return (
    <div className="flex gap-2.5">
      <BigButton tone="quiet" className="flex-1" onClick={() => act(-1, 'Ditolak')}>
        <X size={20} aria-hidden /> Tolak
      </BigButton>
      {item.kind === 'danger' ? (
        <HoldButton onDone={() => act(1, 'Diizinkan sekali')}>Tahan untuk hapus</HoldButton>
      ) : (
        <BigButton className="flex-1" onClick={() => act(1, 'Diizinkan sekali')}>
          {item.kind === 'login' ? (
            <Biometric size={21} aria-hidden />
          ) : (
            <Check size={20} aria-hidden />
          )}
          {item.kind === 'plan' ? 'Setujui' : 'Izinkan'}
        </BigButton>
      )}
    </div>
  )
}

export function Deck() {
  const { pending, setCover } = useApp()
  const [way, setWay] = useState(1)

  return (
    <div className="flex h-full flex-col bg-surface-canvas px-4 pb-[calc(var(--m-bottom)+8px)] pt-[var(--m-top)]">
      <header className="flex items-center justify-between">
        <h1 className="pl-2 text-[22px] font-semibold text-primary">
          {pending.length ? `${String(pending.length)} menunggu kamu` : 'Beres semua'}
        </h1>
        <IconButton icon={X} label="Tutup" onClick={() => setCover(null)} />
      </header>
      {pending.length ? (
        <>
          <div className="relative mb-[62px] mt-3 grow">
            <AnimatePresence custom={way}>
              {pending.slice(0, 3).map((item, i) => (
                <Card key={item.id} item={item} depth={i} swiped={setWay} />
              ))}
            </AnimatePresence>
          </div>
          <Actions key={pending[0].id} item={pending[0]} swiped={setWay} />
        </>
      ) : (
        <div className="grid grow place-content-center justify-items-center gap-5 text-center">
          <Face id="mochi" size={128} live />
          <p className="max-w-[260px] text-[17px] leading-relaxed text-secondary">
            Semua Bot sudah dapat jawabannya dan lanjut bekerja.
          </p>
          <BigButton onClick={() => setCover(null)}>Kembali ke kantor</BigButton>
        </div>
      )}
    </div>
  )
}
