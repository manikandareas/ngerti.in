import { useEffect, useState } from 'react'

import { api } from '../../../api'
import { t } from '../../../i18n'
import {
  providerBilledToLabel,
  providerSourceLabel,
  providersForRuntime,
} from '../../../lib/providerPresentation'
import { AppSelect } from '../../ui/select'
import { Tooltip } from '../../ui/tooltip'

import type { ProviderConnection } from '../../../types/provider-connections'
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
  const [connections, setConnections] = useState<ProviderConnection[]>([])

  useEffect(() => {
    if (!teamId || typeof window.api?.atlasListProviderConnections !== 'function') return
    let active = true

    void api
      .atlasListProviderConnections(teamId)
      .then((rows) => active && setConnections(rows))
      .catch(() => undefined)

    return () => {
      active = false
    }
  }, [teamId])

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
        triggerClassName="max-w-[180px] text-[12px]"
        options={[
          { value: OWN, label: t('Agent sign-in') },
          ...usable.map((connection) => ({
            value: connection.connectionId,
            label: `${connection.label} · ${providerSourceLabel(connection.scope)}`,
          })),
        ]}
      />
    </Tooltip>
  )
}
