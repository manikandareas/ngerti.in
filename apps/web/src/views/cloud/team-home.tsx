import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { BindAccountDialog } from '../BindAccountDialog'

import { applyFilter } from './shared'
import { IntegrationCatalog } from './team-home-table'

import type { IntegrationPlatformRow } from './team-home-bind'
import type { TeamHomeViewProps } from './team-home-props'

export function TeamHomeView({
  teamId,
  instaboxAccounts,
  loading,
  filter,
  onFilterChange,
  onOpenConnectorInfo,
  onChanged,
}: TeamHomeViewProps) {
  const [binding, setBinding] = useState(false)
  const rows: IntegrationPlatformRow[] = instaboxAccounts.map((account) => ({
    key: `instabox:${account.id}`,
    provider: 'instabox',
    account: account.label,
    principal: t('API key'),
    status: t('instabox account'),
    onAction: () => onOpenConnectorInfo({ provider: 'instabox', connectorId: account.id, name: account.label }),
    onDelete: () => api.unbindInstaboxAccount(teamId, account.id),
  }))
  const filtered = applyFilter(rows, filter, (row) => row.account + ' instabox')

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex justify-end px-8 pb-2">
        <Button size="sm" variant="secondary" onClick={() => setBinding(true)}>
          {t('Connect instabox account')}
        </Button>
      </div>
      <IntegrationCatalog
        teamId={teamId}
        visibleRows={filtered}
        loading={loading}
        filter={filter}
        onFilterChange={onFilterChange}
        onOpen={(group) =>
          group.length === 1
            ? group[0].onAction?.()
            : onOpenConnectorInfo({ provider: 'instabox', connectorId: 'all', name: 'instabox' })
        }
      />
      {binding && (
        <BindAccountDialog
          open={binding}
          teamId={teamId}
          initialProvider="instabox"
          onClose={() => setBinding(false)}
          onBound={onChanged}
        />
      )}
    </div>
  )
}
