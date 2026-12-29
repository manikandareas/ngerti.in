import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { RUNTIME_INSTANCES_CHANGED } from '../../hooks/useRuntimeInstances'
import { t } from '../../i18n'
import { needsProviderSetup } from '../../lib/providerPresentation'

import { AddProviderDialog } from './AddProviderDialog'
import { EditProviderDialog } from './ProviderDialogs'

import type { ProviderConnection } from '../../types/provider-connections'

export function useTeamKeySetup(teamId: string, finish: () => void) {
  const [addingKey, setAddingKey] = useState(false)
  const { data: admin } = useQuery({
    queryKey: ['provider-admin', teamId],
    queryFn: async () =>
      (await api.atlasListTeams()).some(
        (team) => team.id === teamId && team.role === 'ADMINISTRATOR',
      ),
  })
  const [repair, setRepair] = useState<ProviderConnection>()
  const connections = useQuery({
    queryKey: ['provider-connections', teamId],
    queryFn: () => api.atlasListProviderConnections(teamId),
    enabled: admin === true,
  })

  function onSaved() {
    setRepair(undefined)
    setAddingKey(false)
    void connections.refetch()
    window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
    finish()
  }
  const dialog = repair ? (
    <EditProviderDialog
      teamId={teamId}
      connection={repair}
      onClose={() => setRepair(undefined)}
      onSaved={onSaved}
    />
  ) : addingKey ? (
    <AddProviderDialog teamId={teamId} onClose={() => setAddingKey(false)} onSaved={onSaved} />
  ) : null
  const actions = (
    <>
      {admin &&
        connections.data
          ?.filter(
            (c) =>
              c.scope === 'org' && c.canManage && c.status === 'ready' && needsProviderSetup(c),
          )
          .map((c) => (
            <Button
              key={c.connectionId}
              variant="secondary"
              className="mb-3 w-full"
              onClick={() => setRepair(c)}
            >
              {c.baseUrl
                ? t('Add model IDs for {name}', { name: c.label })
                : t('Edit {name}', { name: c.label })}
            </Button>
          ))}
      {admin && (
        <Button variant="secondary" className="mb-3 w-full" onClick={() => setAddingKey(true)}>
          {t('Add team API key')}
        </Button>
      )}
    </>
  )

  return { dialog, actions }
}
