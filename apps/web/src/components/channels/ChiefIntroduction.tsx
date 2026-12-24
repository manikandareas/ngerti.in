import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { startChiefIntroduction } from '../../api/proactive'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { useFirstChatRuntimes } from '../../views/onboarding/setup/useFirstChatRuntimes'
import { newChatChoiceKey, readNewChatChoice } from '../agent/panel/newChatChoice'
import { useAddAgent } from '../agent/panel/useAddAgent'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'

import { activeAccount, suggestedAccount } from './chiefAccount'
import { ChiefAccountForm } from './ChiefAccountForm'
import { ChiefAccountUnavailable } from './ChiefAccountUnavailable'

import type { ProactiveSettings } from '../../api/proactive'

/** Never use the composer's automatic runtime fallback for a Chief introduction. */
export function ChiefIntroduction({
  teamId,
  settings,
  onStarted,
}: {
  teamId: string
  settings: ProactiveSettings
  onStarted?: () => void
}) {
  const client = useQueryClient()
  const accounts = useFirstChatRuntimes(teamId)
  const { available: options, runtimes, cloud, offer } = accounts
  const [selection, select] = useState<string>()
  const add = useAddAgent(teamId, select, options)
  const [busy, setBusy] = useState(false)
  const [reconnecting, setReconnecting] = useState(false)
  const saved = readNewChatChoice(newChatChoiceKey(teamId, useCurrentUser()?.id))?.runtimeId
  const bound = settings.setupRuntimeId
  const managed = Boolean(offer && selection === offer.connectionId)
  const loading = runtimes.isLoading || cloud.isLoading

  if (!bound && selection === undefined && !loading) {
    const suggested = suggestedAccount({
      options,
      offer,
      managedOffer: settings.managedOffer,
      saved,
    })

    if (suggested !== undefined) select(suggested)
  }
  const active = activeAccount(options, settings, selection)
  // Reopening or reconnecting a pending Bot must not send a billable message.
  const introduce = async () => {
    const runtimeId = active?.apiKeyOf?.runtimeId ?? active?.id

    if (busy || (!runtimeId && !managed)) return
    setBusy(true)
    try {
      await startChiefIntroduction(teamId, settings.chiefRevision, {
        runtimeId,
        providerConnectionId: active?.apiKeyOf?.connectionId,
        managedOffer: managed ? offer : undefined,
        expectedSelectionId: settings.managedOffer?.selectionId,
      })
      onStarted?.()
      await client.invalidateQueries({ queryKey: queryKeys.proactive(teamId) })
      void client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
    } catch (error) {
      toast.apiError(t('Could not start the introduction'), error)
    } finally {
      setBusy(false)
    }
  }

  if (loading)
    return (
      <p role="status" className="text-sm text-secondary">
        {t('Checking accounts…')}
      </p>
    )
  if (runtimes.isError)
    return (
      <Button size="sm" onClick={() => void runtimes.refetch()}>
        {t('Retry loading accounts')}
      </Button>
    )

  if (bound && !active)
    return (
      <ChiefAccountUnavailable
        teamId={teamId}
        target={runtimes.data?.find(
          (instance) => instance.id === bound && instance.chat?.privateComputer,
        )}
        connectionId={settings.setupConnectionId}
        retry={() => void runtimes.refetch()}
        reconnecting={reconnecting}
        setReconnecting={setReconnecting}
      />
    )

  return (
    <ChiefAccountForm
      teamId={teamId}
      accounts={accounts}
      add={add}
      bound={Boolean(bound)}
      managed={managed}
      active={active}
      onSelect={select}
      busy={busy}
      onStart={() => void introduce()}
    />
  )
}
