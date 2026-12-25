// Outside the app's own pages: connecting a server, the lock screen and home screen widgets.
import clsx from 'clsx'
import { Mic } from 'lucide-react'
import { useState } from 'react'

import { Bao } from '../components/runtime/Scenery'

import { Face } from './kit'
import { useApp, useSeconds } from './store'

const wall = 'm-wall flex h-full flex-col text-white'

export function Lock() {
  const { setCover, os, pending, decide, running, setRunning } = useApp()
  const [open, setOpen] = useState(true)
  const time = useSeconds(134, running)
  const first = pending.find((item) => item.id === 'd1')

  return (
    <div className={wall}>
      <button
        type="button"
        onClick={() => setCover(null)}
        aria-label="Buka Ngertiin"
        className={clsx(
          'px-7 pt-[calc(var(--m-top)+18px)]',
          os === 'ios' ? 'text-center' : 'text-left',
        )}
      >
        <span className="block text-[19px] font-medium">Kamis, 24 Desember</span>
        <span
          className={clsx(
            'block leading-none tabular-nums tracking-[-0.03em]',
            os === 'ios' ? 'text-[92px] font-semibold' : 'mt-2 text-[84px] font-light',
          )}
        >
          14.05
        </span>
      </button>
      <span className="grow" />
      <div className="space-y-2.5 px-3 pb-[calc(var(--m-bottom)+30px)]">
        {first && (
          <article className="m-notice">
            <button
              type="button"
              className="flex w-full items-start gap-3 text-left"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              <Face id="aria" size={44} />
              <span className="min-w-0 grow">
                <span className="flex justify-between text-[15px]">
                  <strong className="font-semibold">Aria perlu izin</strong>{' '}
                  <span className="text-white/70">baru saja</span>
                </span>
                <span className="mt-0.5 block text-[16px] leading-snug">
                  Menjalankan migrasi di staging, di MacBook Andra
                </span>
              </span>
            </button>
            {open && (
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => decide('d1', 'Ditolak')}
                  className="m-press min-h-11 flex-1 rounded-[13px] bg-white/15 text-[16px] font-semibold"
                >
                  Tolak
                </button>
                <button
                  type="button"
                  onClick={() => decide('d1', 'Diizinkan sekali')}
                  className="m-press min-h-11 flex-1 rounded-[13px] bg-white text-[16px] font-semibold text-[#1a1820]"
                >
                  Izinkan sekali
                </button>
              </div>
            )}
          </article>
        )}
        <article className="m-notice">
          <div className="flex items-center gap-3">
            <Face id="mochi" size={56} live={running} />
            <div className="min-w-0 grow">
              <p className="text-[17px] font-semibold">Briefing sore</p>
              <p className="truncate text-[15px] text-white/80">
                {running ? 'Bertanya ke Maya soal biaya' : 'Dihentikan'}
              </p>
            </div>
            <span className="text-[25px] font-medium tabular-nums text-accent-primary">{time}</span>
          </div>
          <div className="mt-3 flex gap-1.5" role="img" aria-label="Langkah 3 dari 4">
            {[1, 1, 2, 0].map((state, i) => (
              <span
                key={['a', 'b', 'c', 'd'][i]}
                className={clsx(
                  'h-2 flex-1 rounded-sm',
                  state ? 'bg-accent-primary' : 'bg-white/20',
                  state === 2 && running && 'm-led',
                )}
              />
            ))}
          </div>
          {running && (
            <button
              type="button"
              onClick={() => setRunning(false)}
              className="m-press mt-3 min-h-11 w-full rounded-[13px] bg-white/15 text-[16px] font-semibold"
            >
              Hentikan
            </button>
          )}
        </article>
      </div>
    </div>
  )
}

export function Widgets() {
  const { setCover, setTalking, pending } = useApp()
  const open = (next: () => void) => () => {
    setCover(null)
    next()
  }

  return (
    <div className={clsx(wall, 'gap-4 px-6 pt-[calc(var(--m-top)+16px)]')}>
      <button
        type="button"
        onClick={() => setCover(null)}
        className="m-press relative h-[168px] overflow-hidden rounded-[26px] bg-[#ffe4bb] text-left text-[#3a231c]"
      >
        <svg
          viewBox="0 0 92 44"
          className="absolute inset-0 size-full"
          preserveAspectRatio="xMidYMax slice"
          shapeRendering="crispEdges"
          aria-hidden
        >
          <path fill="#d19e78" d="M0 33h92v3H0z" />
          <path fill="#f1bb80" d="M0 36h92v8H0z" />
          <Bao x={64} idle />
        </svg>
        <span className="absolute left-5 top-4 text-[21px] font-semibold leading-tight">
          2 Bot bekerja
          <span className="block text-[15px] font-normal">Berikutnya jam 16.00</span>
        </span>
      </button>
      <div className="grid grid-cols-2 gap-4">
        <button
          type="button"
          onClick={() => setCover('deck')}
          className="m-press flex aspect-square flex-col rounded-[26px] bg-accent-primary p-4 text-left text-onattention"
        >
          <span className="text-[52px] font-semibold leading-none tabular-nums tracking-[-0.03em]">
            {pending.length}
          </span>
          <span className="mt-1 text-[16px] font-medium">menunggu kamu</span>
          <span className="mt-auto flex -space-x-2">
            {[...new Set(pending.map((item) => item.bot))].slice(0, 4).map((id) => (
              <Face key={id} id={id} size={36} />
            ))}
          </span>
        </button>
        <button
          type="button"
          onClick={open(() => setTalking(true))}
          className="m-press flex aspect-square flex-col justify-between rounded-[26px] bg-[#17131d] p-4 text-left"
        >
          <Mic size={42} strokeWidth={1.8} className="text-accent-primary" aria-hidden />
          <span className="text-[17px] font-semibold leading-snug">Bicara ke Bot</span>
        </button>
      </div>
      <span className="grow" />
      <button
        type="button"
        onClick={() => setCover(null)}
        className="m-press mb-[calc(var(--m-bottom)+36px)] flex flex-col items-center gap-1.5 self-center text-[13px]"
      >
        <img src="/apple-touch-icon.png" alt="" className="size-[64px] rounded-[15px]" />
        Ngertiin
      </button>
    </div>
  )
}
