import { useState } from 'react'

import { PixelMonitor } from '../../../components/secondary-sidebar/PixelMonitor'
import { Button } from '../../../components/ui/button'
import { useCurrentUser } from '../../../hooks/useCurrentUser'
import { t } from '../../../i18n'
import { workspaceDesktopBridge } from '../../../workspace-oauth'
import { AddAgentDialog } from '../../settings/AddAgentDialog'
import { ExecutionModePicker } from '../../settings/ExecutionModePicker'
import { ThisComputerCard } from '../../settings/ThisComputerCard'
import { useDesktopRuntimeAction } from '../../settings/useDesktopRuntimeAction'
import { Sprout } from '../Artwork'

import { LocalHarnesses } from './LocalHarnesses'
import { SetupScreen } from './SetupChrome'
import { useFirstChatRuntimes } from './useFirstChatRuntimes'

import '../../settings/agents.css'
import type { DesktopMode } from '../../../workspace-oauth'

export function ComputerStep({ teamId, onContinue }: { teamId?: string; onContinue: () => void }) {
  const [adding, setAdding] = useState(false)
  const desktop = Boolean(workspaceDesktopBridge()?.localRuntime)
  const userId = useCurrentUser()?.id
  const catalog = useFirstChatRuntimes(teamId)
  const { host, available } = catalog
  const connected = available.length > 0
  const change = useDesktopRuntimeAction(userId, teamId)
  const mode = host.data?.mode ?? 'client_only'
  const busy = change.isPending
  const selectedMode =
    busy && typeof change.variables === 'object' ? (change.variables.mode ?? mode) : mode

  function onMode(next: DesktopMode) {
    if (!host.data || busy || mode === next) return
    change.mutate({
      action: 'set_mode',
      mode: next,
      ...(next === 'device_bridge'
        ? { bridgeLocalFiles: host.data.bridgeLocalFiles === true }
        : {}),
    })
  }

  const addComputer = teamId && (
    <Button
      disabled={busy}
      variant={desktop || connected ? 'ghost' : 'primary'}
      onClick={() => setAdding(true)}
    >
      {t('Add computer')}
    </Button>
  )

  return (
    <>
      {desktop ? (
        <SetupScreen
          wide
          title={t('Where should your Bots run?')}
          subtitle={t('You can change how this Mac connects in Settings → Computers.')}
          illustration={
            <div className="h-14 shrink-0">
              <Sprout />
            </div>
          }
          actions={
            <>
              {addComputer}
              <Button disabled={busy} onClick={onContinue}>
                {t('Continue')}
              </Button>
            </>
          }
        >
          <ThisComputerCard alertsOnly modeMutation={change} />
          {host.isError && (
            <div role="alert" className="flex items-center justify-between gap-3 text-sm">
              {t('Could not check the local runtime.')}
              <Button size="sm" variant="secondary" onClick={() => void host.refetch()}>
                {t('Try again')}
              </Button>
            </div>
          )}
          <ExecutionModePicker
            onboarding
            value={host.data ? selectedMode : null}
            disabled={busy || !host.data || host.isError}
            busy={busy || host.isLoading}
            onValueChange={onMode}
            onRefreshLocal={() => {
              if (host.data?.phase === 'running')
                void catalog.runtimes.refetch({ cancelRefetch: false })
            }}
          />
          {selectedMode === 'full_local_runtime' && teamId && !host.isError && (
            <LocalHarnesses
              teamId={teamId}
              catalog={catalog}
              starting={busy}
              onStart={() => change.mutate('start')}
            />
          )}
        </SetupScreen>
      ) : (
        <SetupScreen
          title={connected ? t('Your computer is connected') : t('Give your Bots a computer')}
          subtitle={
            connected
              ? t('Continue to set up your first chat, or add another computer.')
              : t(
                  'Connect a computer so your Bots can run tools and work on tasks. You can also do this later in Settings → Computers.',
                )
          }
          illustration={
            <div className="relative mx-auto w-48">
              <PixelMonitor />
              <div className="absolute -right-3 bottom-1 h-16">
                <Sprout />
              </div>
            </div>
          }
          actions={
            <>
              {connected ? (
                addComputer
              ) : (
                <Button variant="ghost" onClick={onContinue}>
                  {t('Set up later')}
                </Button>
              )}
              {connected ? <Button onClick={onContinue}>{t('Continue')}</Button> : addComputer}
            </>
          }
        />
      )}
      {adding && teamId && (
        <AddAgentDialog teamId={teamId} onClose={() => setAdding(false)} onAdded={onContinue} />
      )}
    </>
  )
}
