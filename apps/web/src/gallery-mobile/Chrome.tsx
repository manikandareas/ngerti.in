// The phone: device frame, system bars, tab bar, and pages that push and swipe back.
import clsx from 'clsx'
import { AnimatePresence, motion } from 'framer-motion'
import { WifiOff } from 'lucide-react'

import { Face } from './kit'
import { spring } from './motion'
import { useApp, useSeconds } from './store'

function Island() {
  const { running, push, stack, cover } = useApp()
  const time = useSeconds(134, running)
  const busy = running && cover === null && stack.at(-1)?.id !== 'mochi'

  return (
    <motion.button
      type="button"
      aria-label={busy ? 'Buka run Mochi' : 'Dynamic Island'}
      tabIndex={busy ? 0 : -1}
      onClick={() => busy && push('chat', 'mochi')}
      initial={false}
      animate={{ width: busy ? 166 : 124 }}
      transition={spring}
      className="absolute left-1/2 top-[11px] flex h-9 -translate-x-1/2 items-center justify-between overflow-hidden rounded-full bg-black px-1.5 text-[14px] font-semibold tabular-nums text-accent-primary"
    >
      {busy && (
        <>
          <Face id="mochi" size={26} live />
          <span className="pr-1.5">{time}</span>
        </>
      )}
    </motion.button>
  )
}

export function StatusBar({ light }: { light: boolean }) {
  const { os, online } = useApp()

  return (
    <div
      className={clsx(
        'm-status pointer-events-none absolute inset-x-0 top-0 z-50 [&>button]:pointer-events-auto',
        light ? 'text-white' : 'text-primary',
      )}
      data-os={os}
    >
      <span className="tabular-nums">14.05</span>
      {os === 'ios' ? (
        <Island />
      ) : (
        <i className="absolute left-1/2 top-3 size-[22px] -translate-x-1/2 rounded-full bg-black" />
      )}
      <span className="flex items-center gap-1.5">
        {online ? (
          <svg
            width="17"
            height="12"
            viewBox="0 0 17 12"
            fill="currentColor"
            aria-label="Tersambung"
          >
            <path d="M8.5 9.3 10.4 11.4 8.5 12 6.6 11.4zM3.6 6a7 7 0 0 1 9.8 0L12 7.5a5 5 0 0 0-7 0zM.7 3a11 11 0 0 1 15.6 0l-1.4 1.5a9 9 0 0 0-12.8 0z" />
          </svg>
        ) : (
          <WifiOff size={16} aria-label="Offline" />
        )}
        <svg width="27" height="13" viewBox="0 0 27 13" fill="currentColor" aria-hidden>
          <path
            d="M4 0h16a4 4 0 0 1 4 4v5a4 4 0 0 1-4 4H4a4 4 0 0 1-4-4V4a4 4 0 0 1 4-4zm0 1.2A2.8 2.8 0 0 0 1.200 4v5A2.800 2.800 0 0 0 4 11.800h16A2.800 2.800 0 0 0 22.800 9V4A2.800 2.800 0 0 0 20 1.200z"
            fillRule="evenodd"
            opacity=".5"
          />
          <rect x="2.300" y="2.300" width="15" height="8.400" rx="2" />
          <path d="M25 4.500v4c1-.3 1.600-1.100 1.600-2s-.6-1.700-1.600-2z" opacity=".5" />
        </svg>
      </span>
    </div>
  )
}

export function Snack() {
  const { toast, stack } = useApp()

  return (
    <div
      className={clsx(
        'pointer-events-none absolute inset-x-4 z-[45] flex justify-center',
        stack.length ? 'bottom-[calc(var(--m-bottom)+84px)]' : 'bottom-[calc(var(--m-tabs)+4px)]',
      )}
      role="status"
    >
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.key}
            initial={{ y: 24, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ opacity: 0, y: 8 }}
            transition={spring}
            className="pointer-events-auto absolute bottom-0 flex min-h-[52px] items-center gap-2 rounded-[18px] bg-[#2b2933] pl-5 pr-2 text-[15px] leading-snug text-white shadow-[0_8px_28px_rgba(0,0,0,0.28)]"
          >
            <span className="py-3 pr-2">{toast.text}</span>
            {toast.undo && (
              <button
                type="button"
                onClick={toast.undo}
                className="min-h-11 rounded-[12px] px-3 font-semibold text-accent-primary"
              >
                Urungkan
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
