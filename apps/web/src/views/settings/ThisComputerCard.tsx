import { useMutation, useQuery } from '@tanstack/react-query'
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
      void host.refetch()
      toast.info(t('Stop requested. Waiting for this computer to confirm.'))
    },
    onError: (error) => toast.apiError(t('Could not stop remote control.'), error),
  })

  const status = host.data
  const activeMode: DesktopMode = status?.mode ?? 'client_only'
  const bridgeLocalFiles = status?.bridgeLocalFiles === true
  const cuaActive = liveCuaActive || status?.cuaLeaseActive === true
  const cliConflict = status?.phase === 'cli-conflict' && status.cliConflict?.detected

  const sharesCliId = Boolean(
    status?.deviceId && status.deviceId === status.cliConflict?.cliDeviceId,
  )
  const running = status?.phase === 'running' && activeMode !== 'client_only'
  const controls = useQuery({
    queryKey: ['desktop-controls', userId, teamId, activeMode, status?.deviceId],
    enabled: !alertsOnly && running && !!bridge?.controlStatus,
    queryFn: async () => (await bridge?.controlStatus?.()) ?? null,
    refetchInterval: 15_000,
    retry: false,
  })
  const bind = useMutation({
    mutationFn: async () => bridge?.controlStatus?.(true),
    onSuccess: (result) => {
      if (!result?.shortcut) toast.info(t('Control stays off until a shortcut works.'))
    },
    onSettled: () => void controls.refetch(),
    onError: () => toast.error(t('Could not register the stop shortcut.')),
  })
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
            <span>
              {status?.stopPending
                ? t('Stop requested. Waiting for this computer to confirm.')
                : status?.stopShortcut
                  ? t('Remote control is active. Press {shortcut} to stop.', {
                      shortcut: status.stopShortcut,
                    })
                  : t('Remote control is active. Use Stop now to end it.')}
            </span>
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
              {sharesCliId
                ? t('Desktop and CLI share this device ID')
                : t('Ngertiin CLI is already active on this computer')}
            </p>
            <p className="mt-0.5 text-[12px] text-tertiary">
              {sharesCliId
                ? t('Starting Desktop can disconnect the CLI session on this device.')
                : t('The CLI has its own device ID. Starting Desktop keeps the CLI connected.')}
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
                {sharesCliId ? t('Use Desktop (take over)') : t('Start Desktop too')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={modeMutation.isPending}
                onClick={() => modeMutation.mutate({ action: 'set_mode', mode: 'client_only' })}
              >
                {t('Stay in Thin Client mode')}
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
                  ? t('Reconnect this computer')
                  : t('Start local runtime')}
              </Button>
            )}
          </SettingsRow>
        )}

      {running && bridge?.controlStatus && (
        <SettingsRow
          label={t('Emergency stop')}
          description={
            controls.data?.shortcut
              ? t('Press {shortcut} to stop control even outside Ngertiin.', {
                  shortcut: controls.data.shortcut,
                })
              : controls.data?.session === 'wayland'
                ? t(
                    'Allow the system shortcut or follow the GNOME keyboard test. Control stays off until a shortcut works.',
                  )
                : t(
                    'Free Ctrl+Shift+F9 in other apps and try again. Control requires a working shortcut.',
                  )
          }
        >
          {!controls.data?.shortcut && (
            <Button
              size="sm"
              variant="secondary"
              disabled={bind.isPending || controls.isLoading}
              onClick={() => bind.mutate()}
            >
              {t('Set up shortcut')}
            </Button>
          )}
        </SettingsRow>
      )}
      {bridge?.macPermissions && activeMode !== 'client_only' && <MacPermissionSettings />}
      {localRuntime && activeMode === 'device_bridge' && (
        <>
          {bridgeLocalFiles && controls.data?.ownerVerification === false && (
            <SettingsRow
              label={t('File approval unavailable')}
              description={
                controls.data.session === 'windows'
                  ? t(
                      'Set up Windows Hello or a PIN in Sign-in options. Only new downloads in the Ngertiin folder work without verification.',
                    )
                  : t(
                      'Enable polkit authentication in your desktop session. Only new downloads in the Ngertiin folder work without verification.',
                    )
              }
            />
          )}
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
        </>
      )}
    </SettingsGroup>
  )
}
