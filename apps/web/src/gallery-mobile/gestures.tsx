// Touch behaviours shared by the screens: swipe a row, hold a button, drag a sheet away.
import clsx from 'clsx'
import {
  animate,
  AnimatePresence,
  motion,
  useDragControls,
  useMotionValue,
  useTransform,
} from 'framer-motion'
import { useRef, useState } from 'react'

import { spring } from './motion'
import { useApp } from './store'

import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

/** A row that slides left to show its action; a long pull runs it straight away. */
export function SwipeRow({
  action,
  icon: Icon,
  tone = 'neutral',
  onAction,
  children,
}: {
  action: string
  icon: LucideIcon
  tone?: 'neutral' | 'danger'
  onAction: () => void
  children: ReactNode
}) {
  const x = useMotionValue(0)
  const shown = useTransform(x, [-12, 0], [1, 0])
  const run = () => {
    void animate(x, 0, spring)
    onAction()
  }

  return (
    <div className="relative overflow-hidden">
      <motion.button
        type="button"
        onClick={run}
        onFocus={() => void animate(x, -92, spring)}
        onBlur={() => void animate(x, 0, spring)}
        style={{ opacity: shown }}
        className={clsx(
          'absolute inset-y-0 right-0 flex w-[92px] flex-col items-center justify-center gap-1 text-[13px] font-medium',
          tone === 'danger' ? 'bg-status-danger text-inverse' : 'bg-line-control text-primary',
        )}
      >
        <Icon size={20} aria-hidden />
        {action}
      </motion.button>
      <motion.div
        drag="x"
        dragDirectionLock
        dragConstraints={{ left: -92, right: 0 }}
        dragElastic={{ left: 0.5, right: 0 }}
        dragMomentum={false}
        style={{ x }}
        onDragEnd={(_, { offset }) => {
          if (offset.x < -190) run()
          else void animate(x, offset.x < -46 ? -92 : 0, spring)
        }}
        className="relative bg-surface-canvas"
      >
        {children}
      </motion.div>
    </div>
  )
}

/** Fills while held. For what cannot be undone: a slip of the thumb must not be enough. */
export function HoldButton({ children, onDone }: { children: ReactNode; onDone: () => void }) {
  const [held, setHeld] = useState(false)
  const timer = useRef(0)
  const stop = () => {
    window.clearTimeout(timer.current)
    setHeld(false)
  }
  const begin = () => {
    if (held) return
    setHeld(true)
    timer.current = window.setTimeout(() => {
      setHeld(false)
      onDone()
    }, 1100)
  }

  return (
    <button
      type="button"
      onPointerDown={begin}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') begin()
      }}
      onKeyUp={stop}
      onBlur={stop}
      data-held={held}
      className="m-hold min-h-[52px] flex-1 whitespace-nowrap rounded-[16px] px-2 text-[17px] font-semibold"
    >
      <span className="relative">{children}</span>
    </button>
  )
}

export function BottomSheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean
  title: string
  onClose: () => void
  children: ReactNode
}) {
  const controls = useDragControls()
  const { os } = useApp()

  return (
    <AnimatePresence>
      {open && (
        <motion.div key="sheet" className="absolute inset-0 z-40">
          <motion.button
            type="button"
            aria-label="Tutup"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 cursor-default bg-black/45"
          />
          <motion.section
            role="dialog"
            aria-label={title}
            initial={{ y: 700 }}
            animate={{ y: 0 }}
            exit={{ y: 700 }}
            transition={spring}
            drag="y"
            dragListener={false}
            dragControls={controls}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.04, bottom: 1 }}
            onDragEnd={(_, { offset, velocity }) => {
              if (offset.y > 110 || velocity.y > 600) onClose()
            }}
            className={clsx(
              'absolute inset-x-0 bottom-0 flex max-h-[88%] flex-col bg-surface-sheet pb-[var(--m-bottom)]',
              os === 'ios' ? 'rounded-t-[34px]' : 'rounded-t-[28px]',
            )}
          >
            <div
              className="shrink-0 cursor-grab touch-none px-6 pb-3 pt-2.5"
              onPointerDown={(event) => controls.start(event)}
            >
              <span className="mx-auto mb-3 block h-[5px] w-9 rounded-full bg-line-control" />
              <h2 className="text-[21px] font-semibold text-primary">{title}</h2>
            </div>
            <div className="m-scroll min-h-0 overflow-y-auto">{children}</div>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
