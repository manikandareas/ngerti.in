// Redesign: the one panel the list pages (Computers, Skills, Memories, Audit Log) open beside
// their list. Not the chat's sidebar: it sits flush against the list, with no tabs; but its
// header, hero and sections are drawn as the sidebar's are, so every panel reads alike.
import { clsx } from 'clsx'
import { X } from 'lucide-react'

import { DetailSidebarTransition } from '../../components/DetailSidebarTransition'
import { Tooltip } from '../../components/ui/tooltip'

import { iconButton } from './rows'

import type { ReactNode } from 'react'

/** A small fact beside the hero's title, such as a size or a state. */
export const tag =
  'inline-flex h-6 items-center gap-1 rounded-full bg-[rgba(var(--color-text-base),0.05)] px-2.5 text-[11.5px] text-secondary'

/** The panel: a header naming what it shows, then its body, then an optional footer action. */
export function DetailPanel({
  label,
  kind,
  actions,
  footer,
  onClose,
  children,
}: {
  label: string
  /** What the panel shows, as its header names it: "Team skill", "Runtime". */
  kind: string
  /** Icon buttons for the item, before Close. */
  actions?: ReactNode
  footer?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  return (
    <DetailSidebarTransition
      onClose={onClose}
      className="ssr-panel flex min-h-0 w-[420px] max-w-[50%] shrink-0 flex-col [&>.t-detail-sidebar-content]:flex-1 border-l border-line-control/60 bg-[rgb(var(--color-surface-sheet))]"
    >
      {(requestClose) => (
        <section aria-label={label} className="flex min-h-0 flex-1 flex-col">
          <header className="flex h-[42px] shrink-0 items-center gap-0.5 border-b border-line-control/60 pr-2 pl-4">
            <h2 className="min-w-0 flex-1 truncate text-[13px] font-medium text-main">{kind}</h2>
            {actions}
            <Tooltip side="bottom" content="Close">
              <button
                type="button"
                aria-label="Close details"
                onClick={requestClose}
                className={iconButton}
              >
                <X className="size-4" />
              </button>
            </Tooltip>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto pb-6">{children}</div>
          {footer && (
            <footer className="shrink-0 border-t border-line-control/60 p-3">{footer}</footer>
          )}
        </section>
      )}
    </DetailSidebarTransition>
  )
}

/** An icon button in the panel's header. */
export function PanelAction({
  label,
  icon,
  danger,
  disabled,
  onClick,
}: {
  label: string
  icon: ReactNode
  danger?: boolean
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <Tooltip side="bottom" content={label}>
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        className={clsx(
          iconButton,
          '[&>svg]:size-3.5 disabled:opacity-50',
          danger && 'hover:text-status-danger',
        )}
      >
        {icon}
      </button>
    </Tooltip>
  )
}

/** The item itself, large: its icon, its name and a quiet line under it, then its tags. */
export function PanelHero({
  icon,
  title,
  note,
  children,
}: {
  icon: ReactNode
  title: string
  note?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="flex items-start gap-3.5 px-5 pt-5 pb-5">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-[14px] bg-[rgba(var(--color-text-base),0.05)] text-main [&>svg]:size-5">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-[16px] leading-snug font-semibold tracking-tight text-main">
          {title}
        </p>
        {note && <p className="mt-0.5 truncate text-[12px] text-tertiary">{note}</p>}
        {children && <div className="mt-2.5 flex flex-wrap items-center gap-1.5">{children}</div>}
      </div>
    </div>
  )
}

/** Label and value pairs inside a section's group; each child is one `Fact` (or a pair of spans). */
export function Facts({ children }: { children: ReactNode }) {
  return (
    <div className="grid grid-cols-[104px_minmax(0,1fr)] gap-x-3 gap-y-2 px-3 py-2.5 text-[12px]">
      {children}
    </div>
  )
}

export function Fact({
  label,
  mono,
  children,
}: {
  label: string
  mono?: boolean
  children: ReactNode
}) {
  return (
    <>
      <span className="text-tertiary">{label}</span>
      <span
        title={typeof children === 'string' ? children : undefined}
        className={clsx('min-w-0 break-words text-main', mono && 'font-mono text-[11.5px]')}
      >
        {children}
      </span>
    </>
  )
}

/** A warning above the sections, such as a broken chain or a skill Ngertiin will skip. */
export function Notice({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <p className="mx-[10px] flex items-start gap-2 rounded-2xl bg-status-danger/10 px-3 py-2.5 text-[12px] leading-relaxed text-status-danger [&>svg]:mt-0.5 [&>svg]:size-3.5 [&>svg]:shrink-0">
      {icon}
      <span>{children}</span>
    </p>
  )
}
