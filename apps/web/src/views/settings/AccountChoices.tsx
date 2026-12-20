import { useEffect, useState } from 'react'

import { api } from '../../api'
import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { AGENT_PROVIDER } from '../../types/runtime'
import { accountActions } from './agentPresentation'
import { boxAgents } from './boxPresentation'
import { StepActions } from './StepActions'

import type { AgentDevice, LocalAgentProvider } from '../../api/device-types'
import type { RuntimeInstance } from '../../types/runtime'

export function AccountChoices({
  teamId,
  computers,
  instances,
  footer,
  onComputer,
  onSignIn,
  onCreate,
  refresh,
}: {
  teamId: string
  computers: AgentDevice[]
  instances: RuntimeInstance[]
  footer: HTMLElement | null
  onComputer: () => void
  onSignIn: (agent: RuntimeInstance) => void
  onCreate: (device: AgentDevice, provider: LocalAgentProvider) => void
  refresh: () => void
}) {
  const [selected, select] = useState(computers[0]?.deviceId)
  const [waking, setWaking] = useState(false)
  const device = computers.find((entry) => entry.deviceId === selected)
  const agents = device ? boxAgents(device.deviceId, instances) : []
  // A computer may come online between device and catalog requests.
  useEffect(() => {
    if (device?.online && !agents.length) refresh()
  }, [device?.deviceId, device?.online])
  const actions = accountActions(agents)
  const connecting = device?.box?.state === 'creating' || device?.box?.state === 'connecting'
  const paused = device?.box?.state === 'paused'
  const resume = async () => {
    if (!device || waking) return
    setWaking(true)
    try {
      await api.boxResume(device.deviceId, teamId)
      refresh()
    } catch (error) {
      toast.apiError(t('Could not resume computer'), error)
    } finally {
      setWaking(false)
    }
  }

  return (
    <div className="space-y-2">
      {computers.length > 1 || !device ? (
        <AppSelect
          ariaLabel={t('Computer')}
          size="sm"
          value={selected ?? ''}
          onValueChange={select}
          options={computers.map((entry) => ({ value: entry.deviceId, label: entry.label }))}
        />
      ) : (
        <p className="truncate text-xs text-secondary">{device.label}</p>
      )}
      {device &&
        (paused ? (
          <Button size="sm" disabled={waking} onClick={() => void resume()}>
            {t('Resume computer')}
          </Button>
        ) : !device.online || device.box?.updateStartedAt ? (
          <p role="status" className="text-sm text-secondary">
            {connecting
              ? t('Waiting for the computer to connect…')
              : t('This computer is offline.')}
            <Button size="sm" variant="ghost" onClick={refresh}>
              {t('Retry')}
            </Button>
          </p>
        ) : (
          actions.map(({ provider, signIn, reconnect, another }) => (
            <Button
              key={signIn?.id ?? provider}
              size="sm"
              variant="ghost"
              className="w-full justify-start gap-2"
              onClick={() => (signIn ? onSignIn(signIn) : onCreate(device, provider))}
            >
              <AgentProviderIcon provider={provider} className="size-4 shrink-0" />
              <span className="truncate">
                {reconnect
                  ? t('Reconnect {name}', {
                      name: signIn?.local?.agentLabel ?? AGENT_PROVIDER[provider].label,
                    })
                  : another
                    ? t('Add another {name} account', { name: AGENT_PROVIDER[provider].label })
                    : AGENT_PROVIDER[provider].label}
              </span>
            </Button>
          ))
        ))}
      <StepActions footer={footer} className="flex justify-start">
        <Button size="sm" variant="ghost" onClick={onComputer}>
          {t('Add computer')}
        </Button>
      </StepActions>
    </div>
  )
}
