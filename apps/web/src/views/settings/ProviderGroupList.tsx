import clsx from 'clsx'
import { Ellipsis } from 'lucide-react'

import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../components/ui/menu'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'
import {
  PROVIDER_KIND_META,
  needsProviderSetup,
  providerBadgeLabel,
  providerBilledToLabel,
  providerShareSummary,
  providerStatusMeta,
} from '../../lib/providerPresentation'

import { ProviderMark } from './ProviderFields'

import type { ProviderConnection } from '../../types/provider-connections'

const dots = {
  online: 'bg-success',
  pending: 'bg-warning',
  off: 'bg-current text-tertiary',
  error: 'bg-error',
}
const columns = 'grid items-center gap-x-4 gap-y-2 @[720px]:grid-cols-[1.3fr_0.8fr_1fr_1fr_9rem]'

export function ProviderGroup({
  providers,
  busyId,
  onShare,
  onEdit,
  onToggleDisabled,
  onRevoke,
}: {
  providers: ProviderConnection[]
  busyId: string | null
  onShare: (connection: ProviderConnection) => void
  onEdit: (connection: ProviderConnection) => void
  onToggleDisabled: (connection: ProviderConnection) => void
  onRevoke: (connection: ProviderConnection) => void
}) {
  return (
    <div className="text-[13px] text-secondary">
      <div
        className={clsx(
          columns,
          'hidden border-b border-line-control/60 pb-2 text-xs text-tertiary @[720px]:grid',
        )}
      >
        <span>{t('Provider')}</span>
        <span>{t('Status')}</span>
        <span>{t('Models')}</span>
        <span>{t('Access')}</span>
      </div>
      {providers.map((connection) => {
        const status = providerStatusMeta(connection.status)
        const limits = connection.limits
        const missing = connection.status === 'ready' && needsProviderSetup(connection)
        const busy = busyId === connection.connectionId

        return (
          <div
            key={connection.connectionId}
            className={clsx(columns, 'grid-cols-[1fr_auto] border-b border-line-control/60 py-4')}
          >
            <div className="flex min-w-0 items-center gap-3">
              <ProviderMark provider={connection.provider} />
              <div className="min-w-0">
                <div className="truncate font-medium text-main" title={connection.label}>
                  {connection.label}
                </div>
                <Tooltip content={providerBilledToLabel(connection.scope)}>
                  <span className="text-xs text-tertiary">
                    <span className="sr-only">{providerBadgeLabel(connection)}</span>
                    <span aria-hidden>{PROVIDER_KIND_META[connection.provider].label}</span>
                  </span>
                </Tooltip>
              </div>
            </div>
            <span className="flex items-center gap-1.5 text-xs">
              <span
                className={clsx(
                  'size-1.5 shrink-0 rounded-full',
                  dots[missing ? 'pending' : status.tone],
                )}
              />
              {missing
                ? t('Setup needed')
                : connection.status === 'ready'
                  ? t('Configured')
                  : status.label}
            </span>
            <div className="min-w-0 text-xs [overflow-wrap:anywhere]">
              <span className="text-tertiary @[720px]:hidden">{t('Models')} · </span>
              {missing ? (
                <button
                  type="button"
                  disabled={!connection.canManage || busy}
                  onClick={() => onEdit(connection)}
                >
                  {connection.baseUrl ? t('Add model IDs') : t('Review configuration')}
                </button>
              ) : (
                limits?.allowedModels?.join(', ') || t('All models')
              )}
              {limits?.maxMonthlySpendUsd ? (
                <div>{t('Cap: ${amount}/mo', { amount: String(limits.maxMonthlySpendUsd) })}</div>
              ) : null}
              {limits?.maxDailyRuns ? (
                <div>{t('{count} runs/day', { count: String(limits.maxDailyRuns) })}</div>
              ) : null}
            </div>
            <span className="text-xs">{providerShareSummary(connection)}</span>
            {connection.canManage && (
              <div className="col-span-full flex items-center justify-end gap-3 @[720px]:col-span-1">
                <button
                  type="button"
                  className="py-1 text-xs text-secondary hover:text-main disabled:opacity-50"
                  disabled={busy}
                  onClick={() => onShare(connection)}
                >
                  {t('Share with…')}
                </button>
                <Menu>
                  <MenuTrigger
                    disabled={busy}
                    aria-label={t('Manage {name}', { name: connection.label })}
                    className="flex size-7 items-center justify-center rounded-md text-tertiary hover:bg-state-hover hover:text-main"
                  >
                    <Ellipsis className="size-4" />
                  </MenuTrigger>
                  <MenuContent align="end">
                    <MenuItem onClick={() => onEdit(connection)}>{t('Edit')}</MenuItem>
                    <MenuItem onClick={() => onToggleDisabled(connection)}>
                      {connection.status === 'disabled' ? t('Enable') : t('Disable')}
                    </MenuItem>
                    <MenuSeparator />
                    <MenuItem destructive onClick={() => onRevoke(connection)}>
                      {t('Revoke')}
                    </MenuItem>
                  </MenuContent>
                </Menu>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
