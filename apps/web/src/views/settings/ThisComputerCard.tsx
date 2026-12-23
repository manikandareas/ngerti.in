import { useMutation } from '@tanstack/react-query'
import clsx from 'clsx'
import { AlertTriangle, RefreshCw, ShieldAlert } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { UiIcon } from '../../components/ui/ui-icon'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useTeamComputers } from '../../hooks/useTeamComputers'
import { useDesktopRuntimeStatus } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { workspaceDesktopBridge } from '../../workspace-oauth'

import { ExecutionModePicker } from './ExecutionModePicker'
import { MacPermissionSettings } from './MacPermissions'
import { SettingsGroup, SettingsRow } from './shared'
import { HOST_MESSAGES } from './thisComputerPresentation'

import type { useDesktopRuntimeAction } from './useDesktopRuntimeAction'
import type { DesktopMode } from '../../workspace-oauth'

export function ThisComputerCard({
  teamId,
  alertsOnly = false,
  modeMutation,
  onSync,
}: {
  alertsOnly?: boolean
  teamId?: string
  modeMutation: ReturnType<typeof useDesktopRuntimeAction>
  onSync?: () => void
}) {
  const userId = useCurrentUser()?.id
  const bridge = workspaceDesktopBridge()
  const localRuntime = bridge?.localRuntime
  const host = useDesktopRuntimeStatus(userId, 'running')
  const [liveCuaActive, setLiveCuaActive] = useState(false)

  useEffect(() => {
    const onLease = (event: Event) => {
      const detail = (event as CustomEvent<{ active?: boolean } | null>).detail

      setLiveCuaActive(detail?.active === true)
    }

    window.addEventListener('ngertiin:cua-lease', onLease)

    return () => window.removeEventListener('ngertiin:cua-lease', onLease)
  }, [])

  const panicMutation = useMutation({
    mutationFn: async () => {
      if (bridge?.panicStopCua) await bridge.panicStopCua()
      else await localRuntime?.({ action: 'panic_stop' })
    },
    onSuccess: () => {
      setLiveCuaActive(false)
      void host.refetch()
      toast.success(t('Stopped remote control on this Mac.'))
    },
    onError: (error) => toast.apiError(t('Could not stop remote control.'), error),
  })

  const status = host.data
  const activeMode: DesktopMode = status?.mode ?? 'client_only'
  const bridgeLocalFiles = status?.bridgeLocalFiles === true
  const cuaActive = liveCuaActive || status?.cuaLeaseActive === true
  const cliConflict = status?.phase === 'cli-conflict' && status.cliConflict?.detected

  const running = status?.phase === 'running' && activeMode !== 'client_only'
  const devices = useTeamComputers(running ? teamId : undefined)
  const connected = devices?.some(
    ({ online, box, ownerUserId, deviceId }) =>
      online && !box && ownerUserId === userId && deviceId === status?.deviceId,
  )

  const alerts = (
    <>
      {' '}
      {cuaActive && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 bg-status-danger/10 px-4 py-3 text-[12.5px]"
        >
          <div className="flex items-center gap-2 text-status-danger">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{t('Remote control of this Mac is active — Press ⌘⇧. to stop')}</span>
          </div>
          <Button
            variant="destructive"
            size="sm"
            disabled={panicMutation.isPending}
            onClick={() => panicMutation.mutate()}
          >
            {t('Stop now')}
          </Button>
        </div>
      )}
      {cliConflict && (
        <div
          role="alert"
          className="flex items-start gap-2 bg-status-warning/10 px-4 py-3 text-[12.5px]"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-status-warning" />
          <div className="min-w-0 flex-1">
            <p className="font-medium text-main">
              {t('Ngertiin CLI is already active on this Mac')}
            </p>
            <p className="mt-0.5 text-[12px] text-tertiary">
              {t(
                'Desktop paused starting its tunnel so it does not silently disconnect your CLI session. Choose whether to take over with Desktop or keep using CLI.',
              )}
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={modeMutation.isPending}
                onClick={() =>
                  modeMutation.mutate({
                    action: 'set_mode',
                    mode: activeMode === 'client_only' ? 'device_bridge' : activeMode,
                    forceTakeover: true,
                  })
                }
              >
                {t('Use Desktop (take over)')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={modeMutation.isPending}
                onClick={() => modeMutation.mutate({ action: 'set_mode', mode: 'client_only' })}
              >
                {t('Keep CLI active (Thin Client)')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  )

  if (alertsOnly) return alerts

  return (
    <SettingsGroup
      bare
      title={
        <span className="flex flex-wrap items-center gap-3">
          {t('Execution mode')}
          {running && teamId && (
            <span
              role="status"
              className={clsx(
                'flex items-center gap-1.5 text-xs font-normal',
                connected ? 'text-status-success' : 'text-secondary',
              )}
            >
              <span className="size-1.5 rounded-full bg-current" />
              {connected ? t('Connected') : t('Connecting…')}
            </span>
          )}
        </span>
      }
      className="mt-0"
      actions={
        onSync && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onSync}
            data-settings-row={t('Sync my setup')}
          >
            <UiIcon icon={RefreshCw} />
            {t('Sync my setup')}
          </Button>
        )
      }
    >
      {alerts}
      {localRuntime && (
        <ExecutionModePicker
          value={activeMode}
          disabled={modeMutation.isPending}
          onValueChange={(mode) =>
            modeMutation.mutate({
              action: 'set_mode',
              mode,
            })
          }
        />
      )}

      {host.isError && (
        <SettingsRow label={t('Could not check the local runtime.')}>
          <Button size="sm" variant="secondary" onClick={() => void host.refetch()}>
            {t('Retry')}
          </Button>
        </SettingsRow>
      )}
      {status &&
        status.phase !== 'running' &&
        !cliConflict &&
        (status.phase !== 'stopped' || activeMode !== 'client_only') && (
          <SettingsRow label={HOST_MESSAGES[status.phase] ?? t('Local runtime stopped')}>
            {status.phase !== 'unavailable' && (
              <Button
                size="sm"
                variant="secondary"
                disabled={modeMutation.isPending}
                onClick={() => modeMutation.mutate('start')}
              >
                {status.phase === 'disconnected'
                  ? t('Reconnect this Mac')
                  : t('Start local runtime')}
              </Button>
            )}
          </SettingsRow>
        )}

      {bridge?.macPermissions && activeMode !== 'client_only' && <MacPermissionSettings />}
      {localRuntime && activeMode === 'device_bridge' && (
        <SettingsRow
          label={t('Local files')}
          description={t(
            'New downloads go to ~/Downloads/Ngertiin. Other transfers need approval unless you share a folder for this session. Replacing files always needs approval.',
          )}
        >
          <Switch
            checked={bridgeLocalFiles}
            disabled={modeMutation.isPending}
            label={t('Allow local file upload/download over Device Bridge')}
            onChange={(next) =>
              modeMutation.mutate({
                action: 'set_mode',
                mode: 'device_bridge',
                bridgeLocalFiles: next,
              })
            }
          />
        </SettingsRow>
      )}
    </SettingsGroup>
  )
}
