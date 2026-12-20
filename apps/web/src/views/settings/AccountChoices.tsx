import { Plus } from 'lucide-react'
import { useEffect } from 'react'

import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { Choice, Note } from '../../components/runtime/RuntimeChoice'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { AGENT_PROVIDER } from '../../types/runtime'

import { accountActions } from './agentPresentation'
import { boxAgents } from './boxPresentation'
import { StepActions } from './StepActions'
import { useResumeComputer } from './useResumeComputer'

import type { AgentDevice, LocalAgentProvider } from '../../api/device-types'
import type { RuntimeInstance } from '../../types/runtime'

function signInHint(provider: LocalAgentProvider) {
  if (provider === 'opencode' || provider === 'pi') return t('Choose a model provider')

  return t('Sign in with {account}', { account: AGENT_PROVIDER[provider].account })
}

export function AccountChoices({
  teamId,
  computers,
  device,
  select,
  instances,
  footer,
  onComputer,
  onSignIn,
  onCreate,
  refresh,
}: {
  teamId: string
  computers: AgentDevice[]
  device?: AgentDevice
  select: (id: string) => void
  instances: RuntimeInstance[]
  footer: HTMLElement | null
  onComputer: () => void
  onSignIn: (agent: RuntimeInstance) => void
  onCreate: (device: AgentDevice, provider: LocalAgentProvider) => void
  refresh: () => void
}) {
  const { waking, resume } = useResumeComputer(teamId)
  const agents = device ? boxAgents(device.deviceId, instances) : []
  // A computer may come online between device and catalog requests.

  useEffect(() => {
    if (device?.online && !agents.length) refresh()
  }, [device?.deviceId, device?.online])
  const actions = accountActions(agents)
  const connecting = device?.box?.state === 'creating' || device?.box?.state === 'connecting'
  const paused = device?.box?.state === 'paused'

  return (
    <div className="@container space-y-2">
      <div className="flex items-center justify-between gap-4 pb-1">
        <span className="text-[13px] font-medium">{t('Computer')}</span>
        {computers.length > 1 || !device ? (
          <AppSelect
            ariaLabel={t('Computer')}
            size="sm"
            className="min-w-0 max-w-[70%]"
            value={device?.deviceId ?? ''}
            onValueChange={select}
            options={computers.map((entry) => ({ value: entry.deviceId, label: entry.label }))}
          />
        ) : (
          <p className="truncate text-[13px] text-secondary">{device.label}</p>
        )}
      </div>
      {device &&
        (paused ? (
          <div className="grid gap-3">
            <Note>{t('Resume the computer to continue with the same account.')}</Note>
            <Button
              className="min-h-10"
              disabled={waking}
              onClick={() => void resume(device.deviceId, refresh)}
            >
              {t('Resume computer')}
            </Button>
          </div>
        ) : !device.online || device.box?.updateStartedAt ? (
          <p
            role="status"
            className="flex items-center justify-between rounded-xl bg-surface-sunken p-3 text-sm text-secondary"
          >
            {connecting
              ? t('Waiting for the computer to connect…')
              : t('This computer is offline.')}
            <Button size="sm" variant="ghost" onClick={refresh}>
              {t('Retry')}
            </Button>
          </p>
        ) : (
          <div className={actions.length > 2 ? 'grid gap-2 @[396px]:grid-cols-2' : 'space-y-2'}>
            {actions.map(({ provider, signIn, reconnect, another }) => (
              <Choice
                key={signIn?.id ?? provider}
                onClick={() => (signIn ? onSignIn(signIn) : onCreate(device, provider))}
                icon={<AgentProviderIcon provider={provider} className="size-5" />}
                label={
                  reconnect
                    ? t('Reconnect {name}', {
                        name: signIn?.local?.agentLabel ?? AGENT_PROVIDER[provider].label,
                      })
                    : another
                      ? t('Add another {name} account', { name: AGENT_PROVIDER[provider].label })
                      : AGENT_PROVIDER[provider].label
                }
                detail={reconnect || another ? undefined : signInHint(provider)}
              />
            ))}
          </div>
        ))}
      <StepActions footer={footer} className="flex justify-start">
        <Button variant="secondary" className="w-full min-h-10" onClick={onComputer}>
          <Plus size={15} />
          {t('Add computer')}
        </Button>
      </StepActions>
    </div>
  )
}
