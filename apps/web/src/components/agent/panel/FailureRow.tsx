import { t } from '../../../i18n'
import { Button } from '../../ui/button'
import { PX_ERROR, PX_HOURGLASS } from '../../ui/chatGlyphs'
import { PixelIcon } from '../../ui/PixelIcon'

import { CopyMessageButton } from './messageActions'

import type { ReactNode } from 'react'

/**
 * A turn that could not run: what happened and why, then the fix. A Bot chat's
 * "couldn't reply" line and a conversation's failed turn draw it the same way.
 */
export function FailureRow({
  children,
  fix,
  onSwitchAgent,
  onSetUpFallback,
  onRetry,
  retrying = false,
  copyText,
  tone = 'error',
}: {
  children: ReactNode
  /** The way to repair the cause, such as signing the agent in again; it leads the actions. */
  fix?: ReactNode
  /** Opens the agent list: only for the agent's owner, when the agent itself was the cause. */
  onSwitchAgent?: () => void
  /** Sets the failed runtime's team fallback and moves there: only while it has none. */
  onSetUpFallback?: () => void
  onRetry?: () => void
  retrying?: boolean
  copyText?: string
  tone?: 'error' | 'warning'
}) {
  const repair = Boolean(onSwitchAgent || onSetUpFallback || fix)

  return (
    <div className="flex justify-start py-1">
      <div
        className={`${repair ? 'rounded-xl border border-line-control bg-surface-sunken' : tone === 'error' ? 'cb-px-frame tt-frame-error' : 'cb-px-frame'} flex w-full max-w-[560px] items-start gap-2 px-3.5 py-2.5 text-[12.5px] text-secondary`}
        role="alert"
      >
        <PixelIcon
          rows={tone === 'error' ? PX_ERROR : PX_HOURGLASS}
          className={
            tone === 'error' ? 'mt-0.5 shrink-0 text-error' : 'mt-0.5 shrink-0 text-warning'
          }
        />
        <div className="flex min-w-0 flex-col gap-1.5">
          <span>{children}</span>
          {(repair || onRetry || copyText) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {fix}
              {onSwitchAgent && (
                <Button size="sm" variant={fix ? 'secondary' : 'primary'} onClick={onSwitchAgent}>
                  {t('Switch runtime')}
                </Button>
              )}
              {onSetUpFallback && (
                <Button size="sm" variant="ghost" onClick={onSetUpFallback}>
                  {t('Set up fallback')}
                </Button>
              )}
              {onRetry && (
                <Button size="sm" variant="ghost" disabled={retrying} onClick={onRetry}>
                  {t('Retry')}
                </Button>
              )}
              {copyText && <CopyMessageButton text={copyText} label={t('Copy')} />}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
