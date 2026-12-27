import { useState } from 'react'

import { Scenery } from '../../../components/runtime/Scenery'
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
import { MacAccessStep } from './MacAccessStep'
import { SetupScreen } from './SetupChrome'
import { useFirstChatRuntimes } from './useFirstChatRuntimes'

import '../../settings/agents.css'
import type { DesktopMode } from '../../../workspace-oauth'

export function ComputerStep({ teamId, onContinue }: { teamId?: string; onContinue: () => void }) {
  const [adding, setAdding] = useState(false)
  const [bridgeSelected, setBridgeSelected] = useState(false)
  const [access, setAccess] = useState<'device_bridge' | 'full_local_runtime'>()
  const permissions = workspaceDesktopBridge()?.macPermissions
  const desktop = Boolean(workspaceDesktopBridge()?.localRuntime)
  const userId = useCurrentUser()?.id
  const catalog = useFirstChatRuntimes(teamId)
  const { host, available } = catalog
  const connected = available.length > 0
  const change = useDesktopRuntimeAction(userId, teamId)
  const mode = host.data?.mode ?? 'client_only'
  const busy = change.isPending
  const selectedMode = bridgeSelected
    ? 'device_bridge'
    : busy && typeof change.variables === 'object'
      ? (change.variables.mode ?? mode)
      : mode

  function onMode(next: DesktopMode) {
    if (!host.data || busy) return
    // Keep Device Bridge inactive until the user confirms both grants.
    const defer = Boolean(permissions) && next === 'device_bridge'

    setBridgeSelected(defer)
    if (defer || next === mode) return
    change.mutate({
      action: 'set_mode',
      mode: next,
    })
  }

  function advance() {
    if (permissions && selectedMode !== 'client_only') setAccess(selectedMode)
    else onContinue()
  }

  function commit(next: DesktopMode) {
    if (mode === next && (next !== 'device_bridge' || host.data?.phase === 'running'))
      return onContinue()
    change.mutate(
      { action: 'set_mode', mode: next },
      {
        onSuccess: (state) => {
          if (state?.mode === next && (next === 'client_only' || state.phase === 'running'))
            onContinue()
          else {
            setAccess(undefined)
            setBridgeSelected(false)
          }
        },
      },
    )
  }
  if (access)
    return (
      <MacAccessStep
        bridge={access === 'device_bridge'}
        busy={busy}
        onBack={() => setAccess(undefined)}
        onSkip={() => (access === 'device_bridge' ? commit('client_only') : onContinue())}
        onContinue={() => (access === 'device_bridge' ? commit(access) : onContinue())}
      />
    )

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
          subtitle={t('Change how this computer connects at any time in Settings → Computers.')}
          illustration={
            <div className="h-14 shrink-0">
              <Sprout />
            </div>
          }
          actions={
            <>
              {addComputer}
              <Button disabled={busy || host.isLoading} onClick={advance}>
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
          title={connected ? t('Your account is connected') : t('Give your Bots a computer')}
          subtitle={
            connected
              ? t('Continue to your first chat.')
              : (catalog.issue ??
                t('Choose where your Bot can work. You can also set this up later.'))
          }
          illustration={
            <div className="overflow-hidden rounded-2xl">
              <Scenery scene={connected ? 'done' : 'computer'} />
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
        <AddAgentDialog
          teamId={teamId}
          firstChatAccounts={available}
          onClose={() => setAdding(false)}
          onAdded={advance}
        />
      )}
    </>
  )
}
