// The phone's own building blocks: large touch targets, sheets, swipes and holds.
import clsx from 'clsx'
import { ArrowLeft, ChevronLeft, ChevronRight } from 'lucide-react'

import { BotAvatarImage } from '../components/agent/BotAvatarImage'

import { botOf } from './data'
import { useApp } from './store'

import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

export function Face({
  id,
  size = 48,
  live = false,
}: {
  id: string
  size?: number
  live?: boolean
}) {
  const bot = botOf(id)

  return (
    <span
      className="relative grid shrink-0 place-items-center rounded-full"
      style={{ width: size, height: size, background: `rgb(var(--color-avatar-${bot.tint}))` }}
    >
      <BotAvatarImage
        file={bot.look}
        idle={live}
        looping={live && bot.state === 'working'}
        style={{ width: size, height: size }}
      />
    </span>
  )
}

/** Two or three faces overlapping, for a group chat. */
export function Faces({ ids, size = 48 }: { ids: string[]; size?: number }) {
  const small = Math.round(size * 0.68)

  return (
    <span className="relative block shrink-0" style={{ width: size, height: size }}>
      <span className="absolute left-0 top-0">
        <Face id={ids[0]} size={small} />
      </span>
      <span className="absolute bottom-0 right-0 rounded-full ring-2 ring-surface-canvas">
        <Face id={ids[1]} size={small} />
      </span>
    </span>
  )
}

export function IconButton({
  icon: Icon,
  label,
  onClick,
  filled = false,
  className,
}: {
  icon: LucideIcon
  label: string
  onClick: () => void
  filled?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={clsx(
        'm-press grid size-11 shrink-0 place-items-center rounded-full',
        filled ? 'bg-action-primary text-inverse' : 'text-primary',
        className,
      )}
    >
      <Icon size={22} strokeWidth={1.9} aria-hidden />
    </button>
  )
}

export function BigButton({
  children,
  onClick,
  tone = 'primary',
  disabled,
  className,
}: {
  children: ReactNode
  onClick: () => void
  tone?: 'primary' | 'quiet' | 'danger'
  disabled?: boolean
  className?: string
}) {
  const { os } = useApp()

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={clsx(
        'm-press flex min-h-[52px] items-center justify-center gap-2 px-5 text-[17px] font-semibold disabled:opacity-40',
        os === 'ios' ? 'rounded-[16px]' : 'rounded-full',
        tone === 'primary' && 'bg-action-primary text-inverse',
        tone === 'quiet' && 'bg-surface-sunken text-primary',
        tone === 'danger' && 'bg-status-danger text-inverse',
        className,
      )}
    >
      {children}
    </button>
  )
}

/** The bar of a pushed page. iOS centers the title; Android leads with it. */
export function NavBar({
  title,
  note,
  right,
  onTitle,
}: {
  title: ReactNode
  note?: ReactNode
  right?: ReactNode
  onTitle?: () => void
}) {
  const { os, pop } = useApp()
  const ios = os === 'ios'
  const Heading = onTitle ? 'button' : 'div'

  return (
    <header className="relative z-10 flex shrink-0 items-center bg-surface-canvas px-1.5 pb-1.5 pt-[var(--m-top)]">
      <div className={clsx('flex', ios && 'min-w-[88px]')}>
        <IconButton icon={ios ? ChevronLeft : ArrowLeft} label="Kembali" onClick={pop} />
      </div>
      <Heading
        type={onTitle ? 'button' : undefined}
        onClick={onTitle}
        className={clsx('min-w-0 grow', ios ? 'text-center' : 'pl-1 text-left')}
      >
        <span
          className={clsx(
            'block truncate leading-tight text-primary',
            ios ? 'text-[17px] font-semibold' : 'text-[20px] font-medium',
          )}
        >
          {title}
        </span>
        {note && <span className="block truncate text-[13px] text-tertiary">{note}</span>}
      </Heading>
      <div className={clsx('flex justify-end', ios && 'min-w-[88px]')}>{right}</div>
    </header>
  )
}

/** A tab's own heading: large and at the left, with room for one or two actions. */
export function TabHeader({ title, children }: { title: string; children?: ReactNode }) {
  const { os } = useApp()

  return (
    <header className="flex shrink-0 items-center justify-between px-5 pb-2 pt-[var(--m-top)]">
      <h1
        className={clsx(
          'text-primary',
          os === 'ios'
            ? 'text-[32px] font-bold leading-[44px] tracking-[-0.02em]'
            : 'text-[26px] font-normal leading-[44px]',
        )}
      >
        {title}
      </h1>
      <div className="-mr-2.5 flex">{children}</div>
    </header>
  )
}

export function Row({
  lead,
  title,
  note,
  end,
  onClick,
  noteClass,
}: {
  lead?: ReactNode
  title: ReactNode
  note?: ReactNode
  end?: ReactNode
  onClick?: () => void
  noteClass?: string
}) {
  const Body = onClick ? 'button' : 'div'

  return (
    <Body
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={clsx(
        'flex min-h-[60px] w-full items-center gap-3.5 px-5 py-2.5 text-left',
        onClick && 'active:bg-state-hover',
      )}
    >
      {lead}
      <span className="min-w-0 grow">
        <span className="block text-[17px] leading-snug text-primary">{title}</span>
        {note && (
          <span
            className={clsx('mt-0.5 block text-[15px] leading-snug', noteClass ?? 'text-tertiary')}
          >
            {note}
          </span>
        )}
      </span>
      {end ??
        (onClick && <ChevronRight size={18} className="shrink-0 text-tertiary" aria-hidden />)}
    </Body>
  )
}

export function Heading({ children, end }: { children: ReactNode; end?: ReactNode }) {
  return (
    <div className="flex items-end justify-between px-5 pb-1 pt-7">
      <h2 className="text-[17px] font-semibold text-primary">{children}</h2>
      {end}
    </div>
  )
}

export function Toggle({
  on,
  onChange,
  label,
}: {
  on: boolean
  onChange: () => void
  label: string
}) {
  const { os } = useApp()

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={onChange}
      className="m-switch"
      data-os={os}
    >
      <span />
    </button>
  )
}
