import './secondary-sidebar.css'
import { clsx } from 'clsx'
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import type { BotPresence } from '../../api'

export const chip =
  'inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[12px] text-main shadow-[inset_0_0_0_1px_rgb(var(--color-line-control))] transition-colors hover:bg-state-hover'

/** "in 30 min", "5 min ago": a time near now, either way. */
export function fromNow(at: string | null | undefined): string {
  if (!at) return ''
  const minutes = Math.round((Date.parse(at) - Date.now()) / 60_000)
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' })

  if (Math.abs(minutes) < 60) return format.format(minutes, 'minute')
  if (Math.abs(minutes) < 1440) return format.format(Math.round(minutes / 60), 'hour')

  return format.format(Math.round(minutes / 1440), 'day')
}

/** A block: its label, then its group of rows. redesign.css draws the group per layout. */
export function Section({
  id,
  title,
  count,
  children,
}: {
  id: string
  title: string
  count?: number
  children: ReactNode
}) {
  return (
    <section id={`ssr-${id}`} aria-label={title} className="ssr-sec scroll-mt-3">
      {title && (
        <h3 className="ssr-label">
          {title}
          {Boolean(count) && <span>{count}</span>}
        </h3>
      )}
      <div className="ssr-group">{children}</div>
    </section>
  )
}

/** One line: an icon, a clear title and a quiet note, then what it does at the end. */
export function Row({
  icon,
  title,
  note,
  end,
  muted,
  wrap,
  expanded,
  pressed,
  onClick,
  children,
}: {
  icon: ReactNode
  title: string
  note?: string
  /** With onClick it sits inside the row's button, so it must not be a control itself. */
  end?: ReactNode
  muted?: boolean
  /** Two lines for a title that is a sentence, such as a question. */
  wrap?: boolean
  expanded?: boolean
  /** For a row that is one of a set to pick from. */
  pressed?: boolean
  onClick?: () => void
  children?: ReactNode
}) {
  const body = (
    <>
      <span
        className={clsx(
          'ssr-icon flex size-8 shrink-0 items-center justify-center rounded-[10px] [&>svg]:size-4',
          muted ? 'text-tertiary' : 'text-main',
        )}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={clsx(
            'block text-[13px] font-medium leading-[18px]',
            wrap ? 'line-clamp-2' : 'truncate',
            muted ? 'text-tertiary' : 'text-main',
          )}
        >
          {title}
        </span>
        {note && <span className="block truncate text-[11.5px] text-tertiary">{note}</span>}
      </span>
    </>
  )

  return (
    <li className="ssr-row rounded-xl transition-colors hover:bg-state-hover">
      {onClick ? (
        <button
          type="button"
          aria-expanded={expanded}
          aria-pressed={pressed}
          onClick={onClick}
          className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus"
        >
          {body}
          {end}
        </button>
      ) : (
        <div className="flex items-center gap-3 px-2.5 py-2">
          {body}
          {end}
        </div>
      )}
      {children}
    </li>
  )
}

/**
 * What a pane, or with `compact` a section's group, shows with nothing in it: what is missing,
 * a line on what fills it, then what to do about it.
 */
export function Empty({
  icon,
  title,
  note,
  compact,
  children,
}: {
  icon: ReactNode
  title: string
  note?: ReactNode
  /** A row in a section's group, its icon a dashed slot, beside the rows it stands in for. */
  compact?: boolean
  children?: ReactNode
}) {
  if (compact)
    return (
      <div role="status" className="flex items-center gap-3 px-2.5 py-2">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-[10px] border border-dashed border-line-control text-tertiary [&>svg]:size-4">
          {icon}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] font-medium leading-[18px] text-secondary">
            {title}
          </span>
          {note && <span className="block text-[11.5px] leading-4 text-tertiary">{note}</span>}
        </span>
        {children}
      </div>
    )

  return (
    <div
      role="status"
      className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 py-10 text-center"
    >
      <span className="ssr-icon mb-3 flex size-11 items-center justify-center rounded-[14px] text-tertiary [&>svg]:size-5">
        {icon}
      </span>
      <p className="text-[13.5px] font-medium text-main">{title}</p>
      {note && (
        <p className="mt-1 max-w-[280px] text-[12px] leading-[18px] break-words text-tertiary">
          {note}
        </p>
      )}
      {children && <div className="mt-4 flex flex-wrap justify-center gap-2">{children}</div>}
    </div>
  )
}

export function Chevron({ open }: { open: boolean }) {
  return (
    <ChevronRight
      className={clsx('size-4 shrink-0 text-tertiary transition-transform', open && 'rotate-90')}
    />
  )
}

export function presenceLabel(presence: BotPresence) {
  if (presence.state === 'online') return 'Online'
  if (presence.state === 'busy') return 'Busy'
  if (presence.reason === 'sign_in_required') return 'Needs sign-in'
  if (presence.reason === 'usage_limit') return 'Out of usage'

  return presence.reason === 'computer_offline' ? 'Offline' : 'Unavailable'
}

export function LiveDot({ live }: { live: boolean }) {
  return (
    <span
      className={clsx(
        'absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-[rgb(var(--color-surface-sheet))]',
        live ? 'bg-success' : 'bg-line-control',
      )}
    />
  )
}

export const iconButton =
  'flex size-7 shrink-0 items-center justify-center rounded-md text-secondary transition-colors hover:bg-state-hover hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus outline-none'
