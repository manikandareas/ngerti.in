import { useMutation, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { AlertTriangle, ChevronDown, Laptop, ShieldAlert } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { desktopRuntimeKey, useDesktopRuntimeStatus } from '../../hooks/useThisComputer'
import { t } from '../../i18n'
import { refreshRuntimeLists } from '../../lib/query/runtime'
import { workspaceDesktopBridge } from '../../workspace-oauth'

import { LocalExecSection } from './LocalExecSection'
import { LocalRuntimeSection } from './LocalRuntimeSection'

import type { DesktopMode } from '../../workspace-oauth'

const MODES: { id: DesktopMode; title: string; badge?: string; description: string }[] = [
  {
    id: 'client_only',
    title: 'Thin Client',
    badge: 'Default',
    description:
      'Connects to always-on VPS runtimes. Runs zero local agent background processes on this Mac.',
  },
  {
    id: 'device_bridge',
    title: 'Device Bridge',
    badge: 'Private',
    description:
      'Lets your VPS agents drive local Computer Use (local_cua) and local browser on this Mac. Strictly private to your sessions; no AI credentials stored locally.',
  },
  {
    id: 'full_local_runtime',
    title: 'Full Local Runtime',
    description:
      'Runs local AI harnesses (Codex, Claude Code, OpenCode, Pi) on this Mac for zero-trust local coding.',
  },
]

/**
 * Unified "This computer" card embedded inside Settings → Computers when running
 * in the Desktop App. Exposes the Desktop execution mode selector, CLI collision
 * guard, and remote CUA panic-stop controls; low-level diagnostics sit behind Advanced.
 */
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
  const bridge = workspaceDesktopBridge()
  const localRuntime = bridge?.localRuntime
  const client = useQueryClient()
  const hostKey = desktopRuntimeKey(userId)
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

  const modeMutation = useMutation({
    mutationFn: (payload: {
      mode: DesktopMode
      bridgeLocalFiles?: boolean
      forceTakeover?: boolean
    }) =>
      localRuntime?.({
        action: 'set_mode',
        mode: payload.mode,
        ...(payload.bridgeLocalFiles !== undefined
          ? { bridgeLocalFiles: payload.bridgeLocalFiles }
          : {}),
        ...(payload.forceTakeover ? { forceTakeover: true } : {}),
      }) ?? Promise.resolve(null),
    onMutate: () => client.cancelQueries({ queryKey: hostKey }),
    onSuccess: (next) => {
      if (next) client.setQueryData(hostKey, next)
      void refreshRuntimeLists(client)
    },
    onError: (error) => toast.apiError(t('Could not update this computer’s mode.'), error),
  })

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

  return (
    <section
      aria-label={t('This computer')}
      className="mb-6 rounded-xl border border-line-control bg-surface p-5"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-sunken text-secondary">
          <Laptop className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-[14px] font-semibold text-main">{t('This computer')}</h2>
          <p className="mt-0.5 text-[12.5px] text-tertiary">
            {t(
              'Choose how Ngertiin Desktop runs on this Mac. Tasks and routines default to an always-on VPS computer when available.',
            )}
          </p>
        </div>
      </div>

      {cuaActive && (
        <div
          role="alert"
          className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-[12.5px]"
        >
          <div className="flex items-center gap-2 text-red-700 dark:text-red-300">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{t('Remote agent controlling this Mac — Press ⌘⇧. to stop')}</span>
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
          className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-3 text-[12.5px]"
        >
          <div className="flex items-start gap-2 text-amber-800 dark:text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="font-medium">{t('Ngertiin CLI is already active on this Mac')}</p>
              <p className="mt-0.5 text-[12px] opacity-90">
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
                  onClick={() => modeMutation.mutate({ mode: 'client_only' })}
                >
                  {t('Keep CLI active (Thin Client)')}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {localRuntime && (
        <div className="mt-4 space-y-2" role="radiogroup" aria-label={t('Desktop execution mode')}>
          {MODES.map((option) => {
            const selected = activeMode === option.id
            return (
              <label
                key={option.id}
                className={clsx(
                  'flex cursor-pointer items-start gap-3 rounded-lg border px-3.5 py-2.5 transition-colors',
                  selected
                    ? 'border-accent bg-accent/5'
                    : 'border-line-control/80 hover:border-line-control',
                )}
              >
                <input
                  type="radio"
                  name="desktop-execution-mode"
                  value={option.id}
                  checked={selected}
                  disabled={modeMutation.isPending}
                  onChange={() =>
                    modeMutation.mutate({
                      mode: option.id,
                      ...(option.id === 'device_bridge' ? { bridgeLocalFiles } : {}),
                    })
                  }
                  className="mt-1 h-3.5 w-3.5 accent-accent"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[13px] font-medium text-main">{t(option.title)}</span>
                    {option.badge && (
                      <span className="rounded bg-surface-sunken px-1.5 py-0.5 text-[11px] text-secondary">
                        {t(option.badge)}
                      </span>
                    )}
                    {selected && status?.phase === 'running' && option.id !== 'client_only' && (
                      <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                        {t('Connected')}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-[12px] text-tertiary">{t(option.description)}</p>
                  {option.id === 'device_bridge' && selected && (
                    <label className="mt-2 flex items-center gap-2 text-[12px] text-secondary">
                      <input
                        type="checkbox"
                        checked={bridgeLocalFiles}
                        disabled={modeMutation.isPending}
                        onChange={(e) =>
                          modeMutation.mutate({
                            mode: 'device_bridge',
                            bridgeLocalFiles: e.target.checked,
                          })
                        }
                        className="h-3.5 w-3.5 rounded accent-accent"
                      />
                      <span>{t('Allow local file upload/download over Device Bridge')}</span>
                    </label>
                  )}
                </div>
              </label>
            )
          })}
        </div>
      )}

      <details className="group mt-4 border-t border-line-control/70 pt-3" open={defaultExpanded}>
        <summary className="flex cursor-pointer list-none items-center justify-between text-[12.5px] font-medium text-secondary hover:text-main">
          <span>{t('Advanced')}</span>
          <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-4 space-y-8 border-t border-line-control/50 pt-4">
          <LocalRuntimeSection currentTeamId={teamId} onOpenConversation={onOpenConversation} />
          <div className="border-t border-line-control/60 pt-6">
            <LocalExecSection currentTeamId={teamId} onOpenConversation={onOpenConversation} />
          </div>
        </div>
      </details>
    </section>
  )
}
