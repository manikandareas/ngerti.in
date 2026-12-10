import clsx from 'clsx'
import { Pause, Pencil, Play, Share2, Trash2 } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'
import {
  providerBadgeLabel,
  providerBilledToLabel,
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
  onShare,
  onEdit,
  onToggleDisabled,
  onRevoke,
}: {
  connection: ProviderConnection
  busy: boolean
  onShare?: (connection: ProviderConnection) => void
  onEdit: (connection: ProviderConnection) => void
  onToggleDisabled: (connection: ProviderConnection) => void
  onRevoke: (connection: ProviderConnection) => void
}) {
  const status = providerStatusMeta(connection.status)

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
          {connection.scope === 'org' && onShare && (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => onShare(connection)}>
              <Share2 className="mr-1.5 h-3.5 w-3.5" />
              {t('Share with…')}
            </Button>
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
            <h2 className="text-[15px] font-medium text-main">{title}</h2>
          </div>
          <p className="mt-0.5 text-[12.5px] text-tertiary">{description}</p>
        </div>
        {action}
      </div>

      {providers.length === 0 ? (
        <div className="rounded-[10px] border border-line-control/80 bg-surface-raised px-4 py-4 text-[13px] text-tertiary">
          {empty}
        </div>
      ) : (
        <div className="divide-y divide-line-control/50 overflow-hidden rounded-[10px] border border-line-control/80 bg-surface-raised">
          {providers.map((connection) => (
            <ProviderRow
              key={connection.connectionId}
              connection={connection}
              busy={busyId === connection.connectionId}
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
