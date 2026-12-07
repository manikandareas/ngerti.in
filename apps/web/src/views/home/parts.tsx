import clsx from 'clsx'
import { Loader2 } from 'lucide-react'

import { PixelIcon } from '../../components/ui/PixelIcon'

import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

export type HomeProps = {
  teamId: string
  onOpenConversation: (sessionId: string) => void
  onOpenLink: (href: string, beside?: boolean) => boolean
}

/** Opens a team page by its path under `/teams/<id>/`. */
export type OpenPage = (path: string) => boolean

export const POLL_MS = 30_000

// ─── Primitives ────────────────────────────────────────────────────────────

export function SectionHead({ title, hint }: { title: string; hint?: ReactNode }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-4 px-1">
      <h2 className="text-[15px] font-medium text-primary">{title}</h2>
      {hint && <div className="flex items-center gap-3 text-[12px] text-tertiary">{hint}</div>}
    </div>
  )
}

export function Pill({ children, primary, onClick }: { children: ReactNode; primary?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        'flex h-8 items-center gap-2 rounded-full px-3.5 text-[13px] font-medium transition-colors',
        primary
          ? 'bg-action-primary text-inverse hover:opacity-90'
          : 'border border-line-control text-primary hover:bg-state-hover',
      )}
    >
      {children}
    </button>
  )
}

/** Grey outer tray, raised inner card. */
export function Tray({ title, icon: Icon, children }: { title: string; icon: LucideIcon; children: ReactNode }) {
  return (
    <section className="rounded-[20px] bg-surface-sunken p-1.5">
      <h3 className="flex items-center gap-1.5 px-3.5 pb-2 pt-2 text-[13.5px] font-medium text-primary">
        <Icon className="size-3.5 text-tertiary" /> {title}
      </h3>
      <div className="rounded-2xl bg-surface-raised p-1.5 shadow-[0_0_0_1px_var(--surface-hairline)]">
        {children}
      </div>
    </section>
  )
}

export function TrayRow({ children, onClick }: { children: ReactNode; onClick?: () => void }) {
  return (
    <button
      type="button"
      disabled={!onClick}
      onClick={onClick}
      className="flex w-full min-w-0 flex-col items-start gap-0.5 rounded-xl px-2.5 py-2 text-left enabled:hover:bg-state-hover"
    >
      {children}
    </button>
  )
}

export function Quiet({ children }: { children: ReactNode }) {
  return <p className="px-3 py-4 text-center text-[13px] text-tertiary">{children}</p>
}

/**
 * An empty section keeps sample content, blurred and inert, under a note on
 * what will show there, so the page still reads as a page.
 */
export function Ghost({
  art,
  note,
  action,
  children,
}: {
  /** A `PIXEL_ART` sprite drawn above the note. */
  art: string[]
  note: ReactNode
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="relative">
      <div
        aria-hidden
        inert
        className="pointer-events-none select-none opacity-60 blur-[3px] [mask-image:linear-gradient(to_bottom,black_55%,transparent)]"
      >
        {children}
      </div>
      <div className="absolute inset-0 grid place-items-center p-4">
        <div className="flex max-w-xs flex-col items-center gap-3 rounded-2xl bg-surface-raised/90 px-5 py-4 text-center text-[13px] text-secondary shadow-[var(--surface-shadow-raised)] backdrop-blur-sm">
          <PixelIcon rows={art} size={2} className="text-tertiary" />
          {note}
          {action}
        </div>
      </div>
    </div>
  )
}

/** Sprites for the empty sections: `#` is one pixel. */
export const PIXEL_ART = {
  // A sleeping cat: nothing needs you.
  inbox: [
    '#.........#',
    '##.......##',
    '###########',
    '###########',
    '#..#####..#',
    '###########',
    '#####.#####',
    '####.#.####',
    '.#########.',
    '..#######..',
  ],
  board: [
    '###.###.###',
    '###.###.###',
    '...........',
    '###.###....',
    '###.###....',
    '...........',
    '###........',
    '###........',
  ],
  goals: [
    '##.......',
    '########.',
    '#########',
    '########.',
    '##.......',
    '#........',
    '#........',
    '#........',
    '#........',
    '###......',
  ],
  routines: [
    '...#####...',
    '.##.....##.',
    '.#...#...#.',
    '#....#....#',
    '#....#....#',
    '#....###..#',
    '#.........#',
    '#.........#',
    '.#.......#.',
    '.##.....##.',
    '...#####...',
  ],
}

export function Loading() {
  return (
    <div className="flex justify-center py-6 text-tertiary">
      <Loader2 className="size-4 animate-spin" />
    </div>
  )
}
