import { useMutation } from '@tanstack/react-query'
import clsx from 'clsx'
import { AlertTriangle, ChevronDown, ShieldAlert } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { useTeamComputers } from '../../hooks/useTeamComputers'
import { useDesktopRuntimeStatus } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { workspaceDesktopBridge } from '../../workspace-oauth'

import { LocalExecSection } from './LocalExecSection'
import { LocalRuntimeSection } from './LocalRuntimeSection'
import { SettingsGroup, SettingsRow } from './shared'
import { useDesktopRuntimeAction } from './useDesktopRuntimeAction'

import type { DesktopMode } from '../../workspace-oauth'

const MODES: { id: DesktopMode; title: string; badge?: string; description: string }[] = [
  {
    id: 'client_only',
    title: 'Thin client',
    badge: 'Default',
    description:
      'Connects to always-on VPS runtimes. Runs zero local agent background processes on this Mac.',
  },
  {
    id: 'device_bridge',
    title: 'Device bridge',
    badge: 'Private',
    description:
      'Lets your VPS agents drive local Computer Use (local_cua) and local browser on this Mac. Strictly private to your sessions; no AI credentials stored locally.',
  },
  {
    id: 'full_local_runtime',
    title: 'Full local',
    description:
      'Runs local AI harnesses (Codex, Claude Code, OpenCode, Pi) on this Mac for zero-trust local coding.',
  },
]

export function ThisComputerCard({
  teamId,
  onOpenConversation,
  defaultExpanded = false,
}: {
  teamId?: string
  onOpenConversation?: (sessionId: string) => void
  defaultExpanded?: boolean
}) {
  const userId = useCurrentUser()?.id
  const [advanced, setAdvanced] = useState(defaultExpanded)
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

  const modeMutation = useDesktopRuntimeAction(userId, teamId)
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

  const selectedMode = MODES.find((option) => option.id === activeMode) ?? MODES[0]
  const running = status?.phase === 'running' && activeMode !== 'client_only'
  const devices = useTeamComputers(running ? teamId : undefined)
  const connected = devices?.some(
    ({ online, box, ownerUserId, deviceId }) =>
      online && !box && ownerUserId === userId && deviceId === status?.deviceId,
  )

  return (
    <SettingsGroup
      title={t('This computer')}
      description={t(
        'Choose how Ngertiin Desktop runs on this Mac. Tasks and routines default to an always-on VPS computer when available.',
      )}
    >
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
                    bridgeLocalFiles,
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

      {localRuntime && (
        <SettingsRow
          stacked
          label={
            <span className="flex items-center gap-2">
              {t('Execution mode')}
              {running && teamId && (
                <span
                  role="status"
                  className={clsx(
                    'flex items-center gap-1 text-[11.5px] font-normal',
                    connected ? 'text-status-success' : 'text-secondary',
                  )}
                >
                  <span className="size-1.5 rounded-full bg-current" />
                  {connected ? t('Connected') : t('Connecting…')}
                </span>
              )}
            </span>
          }
          description={t(selectedMode.description)}
        >
          <div
            role="radiogroup"
            aria-label={t('Desktop execution mode')}
            className="grid w-full grid-cols-3 gap-0.5 rounded-lg bg-surface-sunken p-0.5"
          >
            {MODES.map((option) => {
              const selected = activeMode === option.id

              return (
                <Button
                  variant="plain"
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={modeMutation.isPending}
                  onClick={() =>
                    !selected &&
                    modeMutation.mutate({
                      action: 'set_mode',
                      mode: option.id,
                      ...(option.id === 'device_bridge' ? { bridgeLocalFiles } : {}),
                    })
                  }
                  className={clsx(
                    'flex h-8 items-center justify-center gap-1.5 rounded-md px-2 text-[12.5px] font-medium transition-colors disabled:cursor-wait',
                    selected
                      ? 'bg-surface-raised text-main shadow-[0_0_0_1px_rgb(var(--color-line-control))]'
                      : 'text-tertiary hover:text-main',
                  )}
                >
                  {t(option.title)}
                  {option.badge && (
                    <span className="text-[10.5px] font-normal text-tertiary">
                      {t(option.badge)}
                    </span>
                  )}
                </Button>
              )
            })}
          </div>
        </SettingsRow>
      )}

      {localRuntime && status?.phase === 'disconnected' && !advanced && (
        <SettingsRow
          label={t('This Mac is disconnected')}
          description={t('Reconnect to register this Mac with your workspace again.')}
        >
          <Button
            size="sm"
            variant="secondary"
            disabled={modeMutation.isPending}
            onClick={() => modeMutation.mutate('start')}
          >
            {t('Reconnect this Mac')}
          </Button>
        </SettingsRow>
      )}

      {localRuntime && activeMode === 'device_bridge' && (
        <SettingsRow
          label={t('Local files')}
          description={t('Allow local file upload/download over Device Bridge')}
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

      <div>
        <Button
          variant="plain"
          type="button"
          aria-expanded={advanced}
          onClick={() => setAdvanced((open) => !open)}
          className="flex h-11 w-full items-center justify-between px-4 text-left text-[13px] font-medium text-secondary transition-colors hover:text-main"
        >
          {t('Advanced')}
          <ChevronDown
            className={clsx('h-3.5 w-3.5 transition-transform', advanced && 'rotate-180')}
          />
        </Button>
        {advanced && (
          <div className="space-y-8 border-t border-line-control/50 px-4 py-5">
            <LocalRuntimeSection currentTeamId={teamId} onOpenConversation={onOpenConversation} />
            <div className="border-t border-line-control/50 pt-6">
              <LocalExecSection currentTeamId={teamId} onOpenConversation={onOpenConversation} />
            </div>
          </div>
        )}
      </div>
    </SettingsGroup>
  )
}
