import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { desktopRuntimeKey, useDesktopDevice, useDesktopRuntimeStatus } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { isThisComputer, unavailable } from '../../lib/agentName'
import { refreshRuntimeLists, useRuntimeInstancesQuery } from '../../lib/query/runtime'
import { AGENT_PROVIDER } from '../../types/runtime'
import { workspaceDesktopBridge } from '../../workspace-oauth'
import { openAddRuntime } from '../onboarding/setup/agentSetupStore'

import { localRuntimeLoginControl } from './agentPresentation'
import { LocalRuntimeActivity } from './LocalRuntimeActivity'
import { RuntimeLoginDialog } from './RuntimeLoginDialog'

import type { RuntimeInstance } from '../../types/runtime'
import type { DesktopRuntimeStatus } from '../../workspace-oauth'

const HOST_MESSAGES: Partial<Record<DesktopRuntimeStatus['phase'], string>> = {
  'cli-conflict': t('Ngertiin CLI is already active on this Mac; resolve the conflict above.'),
  'memory-pressure': t('Local runtime is off because the Mac is low on memory.'),
  'memory-measurement-unavailable': t('Local runtime is off because memory usage could not be measured.'),
  disconnected: t('This computer was disconnected from the workspace.'),
  failed: t('Local runtime could not start.'),
  unavailable: t('Local runtime is unavailable in this build.'),
  running: t('Local runtime host running'),
}

function runtimeStatus(runtime: RuntimeInstance) {
  if (runtime.status === 'disabled') return t('Disabled')
  const reason = unavailable(runtime)

  if (reason) return reason
  if (runtime.notReady) return t('Unavailable')
  if (runtime.local?.online !== true) return t('Connection status unknown')

  return runtime.local.signedIn === true ? t('Ready') : t('Sign-in status unknown')
}

export function RegisteredLocalRuntimes({
  teamId,
  onConnect,
  showAddComputer = true,
  showActivity,
  onOpenConversation,
}: {
  teamId?: string
  onConnect?: () => void
  showAddComputer?: boolean
  showActivity?: boolean
  onOpenConversation?: (sessionId: string) => void
}) {
  const userId = useCurrentUser()?.id
  const bridge = workspaceDesktopBridge()
  const desktop = Boolean(bridge?.projectDeviceId)
  const localRuntime = bridge?.localRuntime
  const [loginRuntimeId, setLoginRuntimeId] = useState<string>()
  const client = useQueryClient()
  const hostKey = desktopRuntimeKey(userId)
  const host = useDesktopRuntimeStatus(userId, 'running')
  const phase = host.data?.phase
  const runtimeDeviceId = host.data?.deviceId
  const changeHost = useMutation({
    mutationFn: (action: 'start' | 'stop') => localRuntime?.(action) ?? Promise.resolve(null),
    onMutate: () => client.cancelQueries({ queryKey: hostKey }),
    onSuccess: (state) => {
      client.setQueryData(hostKey, state)
      void refreshRuntimeLists(client)
    },
    onError: (error) => toast.apiError(t('The local runtime action could not finish.'), error),
  })
  const device = useDesktopDevice(Boolean(teamId && userId))
  const deviceId = runtimeDeviceId ?? device.data
  const computer = userId && deviceId ? { userId, deviceId } : null
  const runtimes = useRuntimeInstancesQuery(computer ? teamId : undefined)
  const registered = (runtimes.isError ? [] : runtimes.data ?? []).filter(
    ({ kind, local }) =>
      kind === 'local' &&
      local &&
      !local.box &&
      isThisComputer(computer, { userId: local.ownerUserId, deviceId: local.deviceId }),
  )

  let message: string | undefined

  if (!teamId) message = t('Select a workspace to see its runtimes.')
  else if (!desktop) message = t('Connect a computer to use its runtimes.')
  else if (!userId || device.isLoading || (computer && runtimes.isLoading))
    message = t('Checking runtimes…')
  else if (!computer) message = t('Could not identify this computer.')
  else if (runtimes.isError) message = t('Could not load runtimes. Try again.')
  else if (!registered.length) message = t('No runtimes are registered on this computer.')
  const hostMessage = host.isError
    ? t('Could not check the local runtime.')
    : phase && HOST_MESSAGES[phase]
  const loginRuntime = registered.find(({ id }) => id === loginRuntimeId)

  return (
    <div className="space-y-3">
      {hostMessage && (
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
        <ul className="divide-y divide-line-control border border-line-control rounded-xl bg-surface-sheet">
          {registered.map((runtime) => {
            const login = localRuntimeLoginControl(runtime)

            return (
              <li key={runtime.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-main">{runtime.label}</p>
                  <p className="text-[12px] text-tertiary">{AGENT_PROVIDER[runtime.provider].label}</p>
                  {login.note && <p className="text-[12px] text-tertiary">{login.note}</p>}
                </div>
                {teamId && login.action ? (
                  <Button variant="secondary" size="sm" onClick={() => setLoginRuntimeId(runtime.id)}>
                    {login.action}
                  </Button>
                ) : (
                  <span className="shrink-0 text-[12px] text-secondary">{runtimeStatus(runtime)}</span>
                )}
              </li>
            )
          })}
        </ul>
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
          {phase && phase !== 'unavailable' && phase !== 'disconnected' && (
            <Button
              variant="secondary"
              size="sm"
              disabled={changeHost.isPending}
              onClick={() => changeHost.mutate(phase === 'running' ? 'stop' : 'start')}
            >
              {phase === 'running' ? t('Stop local runtime') : t('Start local runtime')}
            </Button>
          )}
          {showAddComputer && (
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
      {loginRuntime && teamId && (
        <RuntimeLoginDialog
          teamId={teamId}
          instance={loginRuntime}
          apiKey={loginRuntime.local?.apiKey === true}
          onClose={() => {
            setLoginRuntimeId(undefined)
            void runtimes.refetch()
          }}
        />
      )}
    </div>
  )
}
