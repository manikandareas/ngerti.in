import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { startChiefIntroduction } from '../../api/proactive'
import { t } from '../../i18n'
import { setupRuntimeName } from '../../lib/agentName'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { queryKeys } from '../../lib/query/keys'
import { FirstChatRuntimeSelect } from '../../views/onboarding/setup/FirstChatRuntimeSelect'
import { useFirstChatRuntimes } from '../../views/onboarding/setup/useFirstChatRuntimes'
import { newChatChoiceKey, readNewChatChoice } from '../agent/panel/newChatChoice'
import { useAddAgent } from '../agent/panel/useAddAgent'
import { RuntimeLoginDialog } from '../../views/settings/RuntimeLoginDialog'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'

import type { ProactiveSettings } from '../../api/proactive'

/** Never use the composer's automatic runtime fallback for a Chief introduction. */
export function ChiefIntroduction({
  teamId,
  settings,
}: {
  teamId: string
  settings: ProactiveSettings
}) {
  const client = useQueryClient()
  const { available: options, runtimes } = useFirstChatRuntimes(teamId)
  const [selection, select] = useState<string>()
  const add = useAddAgent(teamId, select, options)
  const [busy, setBusy] = useState(false)
  const [reconnecting, setReconnecting] = useState(false)
  const saved = readNewChatChoice(newChatChoiceKey(teamId, useCurrentUser()?.id))?.runtimeId
  const bound = settings.setupRuntimeId
  if (!bound && selection === undefined && !runtimes.isLoading) {
    const suggested = saved
      ? options.find((option) => option.id === saved)
      : options.length === 1
        ? options[0]
        : undefined
    if (suggested) select(suggested.id)
  }
  const active = options.find((option) =>
    bound
      ? (option.apiKeyOf?.runtimeId ?? option.id) === bound &&
        option.apiKeyOf?.connectionId === settings.setupConnectionId
      : option.id === selection,
  )
  const runtimeId = active?.apiKeyOf?.runtimeId ?? active?.id
  const providerConnectionId = active?.apiKeyOf?.connectionId
  // Reopening or reconnecting a pending Bot must not send a billable message.
  const introduce = async () => {
    if (busy || !runtimeId) return
    setBusy(true)
    try {
      await startChiefIntroduction(teamId, settings.chiefRevision, runtimeId, providerConnectionId)
      await client.invalidateQueries({ queryKey: queryKeys.proactive(teamId) })
      void client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
    } catch (error) {
      toast.apiError(t('Could not start the introduction'), error)
    } finally {
      setBusy(false)
    }
  }
  if (runtimes.isLoading) return null
  if (runtimes.isError)
    return (
      <Button size="sm" onClick={() => void runtimes.refetch()}>
        {t('Retry loading accounts')}
      </Button>
    )

  if (bound && !active) {
    const target = runtimes.data?.find(
      (instance) => instance.id === bound && instance.chat?.privateComputer,
    )
    const canSignIn =
      target && !settings.setupConnectionId && target.chat?.blocked === 'sign_in_required'
    return (
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-secondary">
        {canSignIn && reconnecting && (
          <RuntimeLoginDialog
            teamId={teamId}
            instance={target}
            onClose={() => setReconnecting(false)}
          />
        )}
        <span>
          {settings.setupConnectionId
            ? t('Check this Bot’s saved API key and computer.')
            : t('Reconnect the account used by this Bot.')}
        </span>
        {canSignIn ? (
          <Button size="sm" onClick={() => setReconnecting(true)}>
            {t('Reconnect')}
          </Button>
        ) : (
          <Button size="sm" onClick={() => void runtimes.refetch()}>
            {t('Retry')}
          </Button>
        )}
      </div>
    )
  }
  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 text-xs text-secondary">
      {add.dialog}
      {!bound && (options.length > 1 || (!active && options.length > 0)) ? (
        <FirstChatRuntimeSelect
          runtimes={options}
          active={active}
          onValueChange={select}
          disabled={busy}
        />
      ) : active ? (
        <span className="truncate">{setupRuntimeName(active, options)}</span>
      ) : null}
      {options.length > 0 ? (
        <Button size="sm" disabled={!active || busy} onClick={() => void introduce()}>
          {t('Start chat')}
        </Button>
      ) : (
        <Button size="sm" onClick={add.control.onAddAgent}>
          {t('Connect account')}
        </Button>
      )}
    </div>
  )
}
