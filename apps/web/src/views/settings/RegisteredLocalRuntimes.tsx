import { Button } from '../../components/ui/button'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useDesktopDevice, useDesktopRuntimeStatus } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { isThisComputer } from '../../lib/agentName'
import { useRuntimeInstancesQuery } from '../../lib/query/runtime'
import { workspaceDesktopBridge } from '../../workspace-oauth'
import { openAddRuntime } from '../onboarding/setup/agentSetupStore'

import { LocalRuntimeActivity } from './LocalRuntimeActivity'
import { LocalRuntimeList } from './LocalRuntimeList'
import { HOST_MESSAGES } from './thisComputerPresentation'
import { useDesktopRuntimeAction } from './useDesktopRuntimeAction'

export function RegisteredLocalRuntimes({
  teamId,
  onConnect,
  showAddComputer = true,
  providersOnly = false,
  showActivity,
  onOpenConversation,
}: {
  teamId?: string
  onConnect?: () => void
  showAddComputer?: boolean
  providersOnly?: boolean
  showActivity?: boolean
  onOpenConversation?: (sessionId: string) => void
}) {
  const userId = useCurrentUser()?.id
  const bridge = workspaceDesktopBridge()
  const desktop = Boolean(bridge?.projectDeviceId)
  const localRuntime = bridge?.localRuntime
  const host = useDesktopRuntimeStatus(userId, 'running')
  const phase = host.data?.phase
  const startLabel =
    phase === 'disconnected' ? t('Reconnect this computer') : t('Start local runtime')
  const runtimeDeviceId = host.data?.deviceId
  const changeHost = useDesktopRuntimeAction(userId, teamId)
  const device = useDesktopDevice(Boolean(teamId && userId))
  const deviceId = runtimeDeviceId ?? device.data
  const computer = userId && deviceId ? { userId, deviceId } : null
  const runtimes = useRuntimeInstancesQuery(computer ? teamId : undefined)
  const registered = (runtimes.isError ? [] : (runtimes.data ?? [])).filter(
    ({ kind, local }) =>
      kind === 'local' &&
      local &&
      !local.box &&
      isThisComputer(computer, { userId: local.ownerUserId, deviceId: local.deviceId }),
  )

  let message: string | undefined

  if (!teamId) message = t('Select a workspace to see its runtimes.')
  else if (!desktop) message = t('Add your computer to use an AI account you already have.')
  else if (!userId || device.isLoading || (computer && runtimes.isLoading))
    message = t('Checking runtimes…')
  else if (!computer) message = t('Could not identify this computer.')
  else if (runtimes.isError) message = t('Could not load runtimes. Try again.')
  else if (!registered.length) message = t('No runtimes are registered on this computer.')
  const hostMessage = host.isError
    ? t('Could not check the local runtime.')
    : phase && HOST_MESSAGES[phase]

  return (
    <div className="space-y-3">
      {!providersOnly && hostMessage && (
        <p role="status" className="text-[13px] text-secondary">
          {hostMessage}
        </p>
      )}
      {message && (
        <p role="status" className="text-[13px] text-secondary">
          {message}
        </p>
      )}
      {registered.length > 0 && (
        <LocalRuntimeList
          teamId={teamId}
          registered={registered}
          onRefresh={() => void runtimes.refetch()}
        />
      )}
      {teamId && (
        <div className="flex flex-wrap gap-2">
          {desktop && userId && (
            <Button
              variant="secondary"
              size="sm"
              disabled={device.isFetching || runtimes.isFetching}
              onClick={() => {
                if (localRuntime) void host.refetch()
                void (computer ? runtimes.refetch() : device.refetch())
              }}
            >
              {t('Check again')}
            </Button>
          )}
          {!providersOnly && phase && phase !== 'unavailable' && (
            <Button
              variant="secondary"
              size="sm"
              disabled={changeHost.isPending}
              onClick={() => changeHost.mutate(phase === 'running' ? 'stop' : 'start')}
            >
              {phase === 'running' ? t('Stop local runtime') : startLabel}
            </Button>
          )}
          {!providersOnly && showAddComputer && (
            <Button
              size="sm"
              onClick={() => {
                onConnect?.()
                openAddRuntime(teamId)
              }}
            >
              {t('Add computer')}
            </Button>
          )}
        </div>
      )}
      {showActivity && computer && registered.length > 0 && (
        <LocalRuntimeActivity
          key={`${computer.userId}/${computer.deviceId}`}
          deviceId={computer.deviceId}
          currentTeamId={teamId}
          onOpenConversation={onOpenConversation}
        />
      )}
    </div>
  )
}
