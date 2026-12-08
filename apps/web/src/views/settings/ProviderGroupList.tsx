import clsx from 'clsx'
import { KeyRound, Pause, Pencil, Play, Share2, Trash2 } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'
import {
  providerBackingLabel,
  providerBadgeLabel,
  providerBilledToLabel,
  SHARED_SUBSCRIPTION_TOOLTIP,
  providerShareSummary,
  providerStatusMeta,
} from '../../lib/providerPresentation'

import type { ProviderConnection } from '../../types/provider-connections'
import type { ReactNode } from 'react'

const TONE_CLASS = {
  online: 'bg-success/15 text-success',
  pending: 'bg-warning/15 text-warning',
  off: 'bg-surface-sunken text-tertiary',
  error: 'bg-error/15 text-error',
} as const

function ProviderRow({
  connection,
  busy,
  onSignIn,
  onShare,
  onEdit,
  onToggleDisabled,
  onRevoke,
}: {
  connection: ProviderConnection
  busy: boolean
  onSignIn?: (connection: ProviderConnection) => void
  onShare?: (connection: ProviderConnection) => void
  onEdit: (connection: ProviderConnection) => void
  onToggleDisabled: (connection: ProviderConnection) => void
  onRevoke: (connection: ProviderConnection) => void
}) {
  const status = providerStatusMeta(connection.status)
  const canBrowserSignIn =
    connection.billingMode === 'subscription' &&
    connection.backing !== 'local_device' &&
    ['codex', 'claude-code', 'opencode', 'pi'].includes(connection.provider)

  return (
    <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-[13.5px] font-medium text-main">{connection.label}</span>
          <Tooltip content={providerBilledToLabel(connection.scope)}>
            <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-[11px] font-medium text-secondary">
              {providerBadgeLabel(connection)}
            </span>
          </Tooltip>
          <span
            className={clsx(
              'rounded-full px-2 py-0.5 text-[11px] font-medium',
              TONE_CLASS[status.tone],
            )}
          >
            {status.label}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-tertiary">
          <span>{providerShareSummary(connection)}</span>
          <span>{providerBackingLabel(connection.backing)}</span>
          {connection.backing === 'local_device' ? (
            <span>{t('Managed on your Mac (Full Local Runtime)')}</span>
          ) : null}
          {connection.slotRef?.planLabel ? (
            <span>{t('Plan: {plan}', { plan: connection.slotRef.planLabel })}</span>
          ) : null}
          {connection.runtime ? (
            <span>
              {t('Active turns: {active}/{max}', {
                active: String(connection.runtime.activeTurns),
                max: String(connection.runtime.maxConcurrentTurns),
              })}
            </span>
          ) : null}
          {connection.runtime?.rateLimitedUntil ? (
            <span className="text-warning">
              {t('Rate limited until {time}', {
                time: new Date(connection.runtime.rateLimitedUntil).toLocaleTimeString(),
              })}
            </span>
          ) : null}
          {connection.limits?.allowedModels?.length ? (
            <span>
              {t('Models: {models}', { models: connection.limits.allowedModels.join(', ') })}
            </span>
          ) : null}
          {connection.limits?.maxMonthlySpendUsd ? (
            <span>
              {t('Cap: ${amount}/mo', { amount: String(connection.limits.maxMonthlySpendUsd) })}
            </span>
          ) : null}
          {connection.limits?.maxDailyRuns ? (
            <span>{t('{count} runs/day', { count: String(connection.limits.maxDailyRuns) })}</span>
          ) : null}
        </div>
      </div>

      {connection.canManage && (
        <div className="flex flex-wrap items-center gap-1.5">
          {canBrowserSignIn && onSignIn && (
            <Button
              size="sm"
              variant={connection.status === 'sign_in_required' ? 'primary' : 'secondary'}
              disabled={busy}
              onClick={() => onSignIn(connection)}
            >
              <KeyRound className="mr-1.5 h-3.5 w-3.5" />
              {connection.status === 'sign_in_required' ? t('Sign in') : t('Reconnect')}
            </Button>
          )}
          {connection.scope === 'org' && onShare && (
            <Tooltip
              content={SHARED_SUBSCRIPTION_TOOLTIP()}
              disabled={connection.billingMode !== 'subscription'}
            >
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => onShare(connection)}>
                <Share2 className="mr-1.5 h-3.5 w-3.5" />
                {t('Share with…')}
              </Button>
            </Tooltip>
          )}
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            aria-label={t('Edit {name}', { name: connection.label })}
            onClick={() => onEdit(connection)}
          >
            <Pencil className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            aria-label={
              connection.status === 'disabled'
                ? t('Enable {name}', { name: connection.label })
                : t('Disable {name}', { name: connection.label })
            }
            onClick={() => onToggleDisabled(connection)}
          >
            {connection.status === 'disabled' ? (
              <Play className="h-3.5 w-3.5" />
            ) : (
              <Pause className="h-3.5 w-3.5" />
            )}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            aria-label={t('Revoke {name}', { name: connection.label })}
            onClick={() => onRevoke(connection)}
          >
            <Trash2 className="h-3.5 w-3.5 text-error" />
          </Button>
        </div>
      )}
    </div>
  )
}

export function ProviderGroup({
  title,
  description,
  empty,
  icon,
  action,
  providers,
  busyId,
  onSignIn,
  onShare,
  onEdit,
  onToggleDisabled,
  onRevoke,
}: {
  title: string
  description: string
  empty: string
  icon: ReactNode
  action?: ReactNode
  providers: ProviderConnection[]
  busyId: string | null
  onSignIn?: (connection: ProviderConnection) => void
  onShare?: (connection: ProviderConnection) => void
  onEdit: (connection: ProviderConnection) => void
  onToggleDisabled: (connection: ProviderConnection) => void
  onRevoke: (connection: ProviderConnection) => void
}) {
  return (
    <section aria-label={title} className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            {icon}
            <h2 className="text-[14px] font-semibold text-main">{title}</h2>
          </div>
          <p className="mt-0.5 text-[12.5px] text-tertiary">{description}</p>
        </div>
        {action}
      </div>

      {providers.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-control px-5 py-6 text-[13px] text-tertiary">
          {empty}
        </div>
      ) : (
        <div className="divide-y divide-line-control/70 rounded-xl border border-line-control bg-surface">
          {providers.map((connection) => (
            <ProviderRow
              key={connection.connectionId}
              connection={connection}
              busy={busyId === connection.connectionId}
              onSignIn={onSignIn}
              onShare={onShare}
              onEdit={onEdit}
              onToggleDisabled={onToggleDisabled}
              onRevoke={onRevoke}
            />
          ))}
        </div>
      )}
    </section>
  )
}
