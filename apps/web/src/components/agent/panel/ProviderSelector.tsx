import { useQuery } from '@tanstack/react-query'

import { api } from '../../../api'
import { t } from '../../../i18n'
import {
  providerBilledToLabel,
  providerSourceLabel,
  providersForRuntime,
} from '../../../lib/providerPresentation'
import { AppSelect } from '../../ui/select'
import { Tooltip } from '../../ui/tooltip'

import type { RuntimeInstance } from '../../../types/runtime'

// The agent's own sign-in: no connection is bound.
const OWN = 'own'

/** Picks the AI provider a new chat runs on; hidden when the member has none for this agent. */
export function ProviderSelector({
  teamId,
  runtime,
  value,
  onChange,
}: {
  teamId: string | undefined
  runtime: RuntimeInstance
  value: string | undefined
  onChange: (providerConnectionId: string) => void
}) {
  // Shares Settings' cache key, so a connection added or revoked there shows here at once.
  const { data: connections = [] } = useQuery({
    queryKey: ['provider-connections', teamId] as const,
    queryFn: () => api.atlasListProviderConnections(teamId!),
    enabled: Boolean(teamId) && typeof window.api?.atlasListProviderConnections === 'function',
  })

  const usable = providersForRuntime(connections, runtime)
  const selected = usable.find((connection) => connection.connectionId === value)

  if (!usable.length) return null

  return (
    <Tooltip content={selected ? providerBilledToLabel(selected.scope) : t('Uses this agent’s own sign-in')}>
      <AppSelect
        size="sm"
        ariaLabel={t('AI provider')}
        value={selected?.connectionId ?? OWN}
        onValueChange={(next) => onChange(next === OWN ? '' : next)}
        className="min-w-0 max-w-[180px]"
        triggerClassName="w-full text-[12px]"
        options={[
          { value: OWN, label: t('Agent sign-in') },
          ...usable.map((connection) => ({
            value: connection.connectionId,
            label: connection.label,
            description: providerSourceLabel(connection.scope),
          })),
        ]}
      />
    </Tooltip>
  )
}
