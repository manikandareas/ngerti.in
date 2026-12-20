import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { startChiefIntroduction } from '../../api/proactive'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { firstChatIssue } from '../../views/onboarding/setup/firstChatIssue'
import {
  FirstAccount,
  FirstChatRuntimeSelect,
} from '../../views/onboarding/setup/FirstChatRuntimeSelect'
import { useFirstChatRuntimes } from '../../views/onboarding/setup/useFirstChatRuntimes'
import { RuntimeLoginDialog } from '../../views/settings/RuntimeLoginDialog'
import { newChatChoiceKey, readNewChatChoice } from '../agent/panel/newChatChoice'
import { useAddAgent } from '../agent/panel/useAddAgent'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'

import { PendingComputer } from './PendingComputer'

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
  const { available: options, runtimes, issue } = useFirstChatRuntimes(teamId)
  const [selection, select] = useState<string>()
  const add = useAddAgent(teamId, select, options)
  const [busy, setBusy] = useState(false)
  const [reconnecting, setReconnecting] = useState(false)
  const saved = readNewChatChoice(newChatChoiceKey(teamId, useCurrentUser()?.id))?.runtimeId
  const bound = settings.setupRuntimeId

  if (!bound && selection === undefined && !runtimes.isLoading) {
    // A workspace chat may use this same grant on the organization's computer.
    // Only suggest it on a private computer when there is one unambiguous match.
    const only = options.length === 1 ? options[0] : undefined
    const sameKey = only?.apiKeyOf && saved?.endsWith(`#key:${only.apiKeyOf.connectionId}`)
    const suggested = !saved || sameKey ? only : options.find((option) => option.id === saved)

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
      onStarted?.()
      await client.invalidateQueries({ queryKey: queryKeys.proactive(teamId) })
      void client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
    } catch (error) {
      toast.apiError(t('Could not start the introduction'), error)
    } finally {
      setBusy(false)
    }
  }

  if (runtimes.isLoading)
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

  if (bound && !active) {
    const target = runtimes.data?.find(
      (instance) => instance.id === bound && instance.chat?.privateComputer,
    )

    if (target?.local?.box && !target.local.online)
      return (
        <PendingComputer
          teamId={teamId}
          deviceId={target.local.deviceId}
          retry={() => void runtimes.refetch()}
        />
      )
    const canSignIn =
      target && !settings.setupConnectionId && target.chat?.blocked === 'sign_in_required'

    return (
      <div className="mb-3 flex w-full max-w-[440px] flex-wrap items-center gap-3 rounded-xl bg-surface-sunken p-3 text-left text-sm text-secondary">
        {canSignIn && reconnecting && (
          <RuntimeLoginDialog
            teamId={teamId}
            instance={target}
            onClose={() => setReconnecting(false)}
          />
        )}
        <span>
          {!target
            ? t('This computer is unavailable.')
            : settings.setupConnectionId
              ? (firstChatIssue([target], settings.setupConnectionId) ??
                (target?.chat?.keys.some(
                  (key) =>
                    key.connectionId === settings.setupConnectionId && key.scope === 'personal',
                )
                  ? t('Reconnect this account in provider settings.')
                  : t('This account is unavailable. Ask your team admin to restore access.')))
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
    <div className="mb-3 w-full max-w-[440px] space-y-3 text-sm text-secondary">
      {add.dialog}
      {issue ? (
        <p role="status" className="rounded-xl bg-surface-sunken px-3 py-2.5 text-left">
          {issue}
        </p>
      ) : (
        <p>
          {active
            ? t('Check the account before starting your first chat.')
            : t('Connect an account to get started')}
        </p>
      )}
      {!bound && (options.length > 1 || (!active && options.length > 0)) ? (
        <FirstChatRuntimeSelect
          runtimes={options}
          active={active}
          onValueChange={select}
          disabled={busy}
        />
      ) : active ? (
        <div className="rounded-xl border border-line-control px-3 py-2.5">
          <FirstAccount runtime={active} choices={options} />
        </div>
      ) : null}
      {options.length > 0 ? (
        <Button
          className="w-full min-h-10"
          disabled={!active || busy}
          onClick={() => void introduce()}
        >
          {t('Start chat')}
        </Button>
      ) : (
        <Button className="w-full min-h-10" onClick={add.control.onAddAgent}>
          {t('Connect account')}
        </Button>
      )}
    </div>
  )
}
