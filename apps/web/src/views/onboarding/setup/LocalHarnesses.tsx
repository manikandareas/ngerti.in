import { Download, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { agentTier } from '../../../lib/agentName'
import { AGENT_PROVIDER } from '../../../types/runtime'
import { canManage } from '../../settings/agentPresentation'
import { BoxAgentSetup } from '../../settings/BoxAgentSetup'
import { useAgentDevices } from '../../settings/useAgentDevices'
import { HarnessArt } from './HarnessArt'
import type { LocalAgentProvider } from '../../../api/device-types'
import { LocalRuntimeList } from '../../settings/LocalRuntimeList'
import { HOST_MESSAGES } from '../../settings/thisComputerPresentation'

import type { useFirstChatRuntimes } from './useFirstChatRuntimes'

export function LocalHarnesses({
  teamId,
  catalog: { computer, host, instances, runtimes },
  starting,
  onStart,
}: {
  teamId: string
  catalog: ReturnType<typeof useFirstChatRuntimes>
  starting: boolean
  onStart: () => void
}) {
  const phase = host.data?.phase
  const running = !starting && phase === 'running'
  const registered = instances.filter(
    (runtime) =>
      runtime.kind === 'local' && !runtime.local?.box && agentTier(runtime, computer) === 'local',
  )
  const [adding, setAdding] = useState<LocalAgentProvider>()
  const deviceId = computer?.deviceId
  const devices = useAgentDevices(() => 0, JSON.stringify([teamId, deviceId, running]), {
    teamId,
    enabled: running && Boolean(deviceId),
  })
  const device = devices.list?.devices.find(
    (item) => item.deviceId === deviceId && !item.box && item.online && canManage(item),
  )
  const installable = (['claude-code', 'codex', 'opencode', 'pi'] as const).filter(
    (provider) => !registered.some((item) => item.provider === provider),
  )
  const { refetch } = runtimes
  const [finishedAttempt, setFinishedAttempt] = useState<number>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!running) return
    // Registration trails host startup. Refresh briefly, then rely on normal catalog polling.
    let cancelled = false
    let timer: number

    async function check(delay: number) {
      const result = await refetch({ cancelRefetch: false })

      if (cancelled) return
      if (result.isError || delay >= 8000) {
        setFinishedAttempt(attempt)

        return
      }
      timer = window.setTimeout(() => void check(delay * 2), delay)
    }
    void check(1000)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [attempt, refetch, running, teamId])

  const canInstall = device && runtimes.isSuccess && installable.length > 0

  if (running && (registered.length > 0 || canInstall)) {
    return (
      <>
        <LocalRuntimeList
          onboarding
          teamId={teamId}
          registered={registered}
          onRefresh={() => void refetch()}
        >
          {canInstall &&
            installable.map((provider) => (
              <li
                key={provider}
                className="group flex min-w-0 flex-col items-center gap-2 bg-surface-sheet px-2 py-4"
              >
                <HarnessArt provider={provider} ready={false} />
                <span className="text-[13px] font-medium">{AGENT_PROVIDER[provider].label}</span>
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={t('Install {name}', { name: AGENT_PROVIDER[provider].label })}
                  onClick={() => setAdding(provider)}
                >
                  <Download size={12} />
                  {t('Install')}
                </Button>
              </li>
            ))}
        </LocalRuntimeList>
        {adding && device && (
          <BoxAgentSetup
            teamId={teamId}
            device={device}
            provider={adding}
            agents={registered}
            onDone={() => {
              setAdding(undefined)
              void refetch()
            }}
          />
        )}
      </>
    )
  }

  if (starting || (running && finishedAttempt !== attempt)) {
    return (
      <p role="status" className="flex items-center gap-2 text-[13px] text-secondary">
        <Loader2 aria-hidden className="size-4 motion-safe:animate-spin" />
        {t('Checking runtimes…')}
      </p>
    )
  }

  if (!phase || phase === 'cli-conflict') return null
  let message = HOST_MESSAGES[phase] ?? t('Local runtime stopped')

  if (running) {
    message = runtimes.isError
      ? t('Could not load runtimes. Try again.')
      : t('No runtimes are registered on this computer.')
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-secondary">
      <p role="status">{message}</p>
      {phase !== 'unavailable' && (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            setAttempt((n) => n + 1)
            if (!running) return onStart()
            void host.refetch()
          }}
        >
          {phase === 'disconnected' ? t('Reconnect this computer') : t('Try again')}
        </Button>
      )}
    </div>
  )
}
