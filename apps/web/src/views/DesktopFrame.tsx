import { Monitor } from 'lucide-react'

import { PageMeta } from '../app/pageMeta'
import { t } from '../i18n'

import type { DesktopPhase } from '../lib/desktopConnection'

/** The desktop's frame: its name in the header, and what stands between the user and it. */
export function DesktopFrame({
  title,
  phase,
  status,
  action,
  switcher,
  onRetry,
  host,
}: {
  title: string
  phase: DesktopPhase
  status?: string
  action?: React.ReactNode
  /** Which of the Box's displays to show, for a Box's desktop. */
  switcher?: React.ReactNode
  onRetry: () => void
  host: React.RefObject<HTMLDivElement | null>
}) {
  const overlay =
    phase.kind === 'connecting'
      ? t('Connecting to the desktop…')
      : phase.kind === 'reconnecting'
        ? t('Reconnecting…')
        : undefined

  return (
    <PageMeta pageKey="team.desktop" title={title} icon={<Monitor className="h-3.5 w-3.5" />}>
      <div className="flex h-full min-h-0 w-full min-w-0 flex-col gap-2 p-3 [overflow-wrap:anywhere]">
        <div className="desktop-bar px-corners order-last flex min-w-0 shrink-0 flex-wrap items-center gap-2 p-2.5 text-xs text-tertiary">
          <span
            aria-hidden
            className={
              phase.kind === 'connected'
                ? 'desktop-led px-corners size-2 shrink-0 bg-success'
                : 'desktop-led px-corners size-2 shrink-0 bg-line-control'
            }
          />
          <span className="max-w-[40%] shrink-0 truncate font-medium text-main" title={title}>
            {title}
          </span>
          {switcher}
          <span role="status" className="min-w-24 flex-1 break-words">
            {status}
          </span>
          {phase.kind === 'connected' && action}
        </div>
        <div className="desktop-screen px-corners relative min-h-0 flex-1 overflow-hidden">
          <div ref={host} className="absolute inset-0 flex min-w-0 overflow-hidden" />
          {(overlay || phase.kind === 'stopped') && (
            <div
              role="status"
              className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-state-selected px-4 text-center text-sm text-secondary"
            >
              {phase.kind === 'stopped' ? phase.message : overlay}
              {phase.kind === 'stopped' && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="desktop-button px-corners px-3 py-1 text-xs font-medium text-main"
                >
                  {phase.reason === 'offline' ? t('Resume') : t('Try again')}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </PageMeta>
  )
}
