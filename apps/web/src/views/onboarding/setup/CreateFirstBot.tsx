import { useState } from 'react'

import { useAddAgent } from '../../../components/agent/panel/useAddAgent'
import { useRuntimeModelConfig } from '../../../components/agent/panel/useRuntimeModelConfig'
import { CloudNotice } from '../../../components/cloud/CloudNotice'
import { accountRevision } from '../../../lib/providerPresentation'

import { firstAvatar } from './firstAvatar'
import { FirstBot } from './FirstBot'
import { FirstBotPicker } from './FirstBotPicker'
import { useFirstChatRuntimes } from './useFirstChatRuntimes'

import type { Look } from './Portrait'
import type { CloudSelection } from '../../../api/cloud'
import type { FirstBotSetup } from '../../../api/proactive'
import type { SessionConfigPick } from '../../../api/session-config-types'
import type { ModelControl } from '../../../components/agent/panel/ModelSelector'
import type { RuntimeInstance } from '../../../types/runtime'

function initialFirstBotSelection(
  available: RuntimeInstance[],
  offer: CloudSelection | undefined,
  loading: boolean,
): string | undefined {
  if (loading) return undefined
  if (offer && available.length === 0) return offer.connectionId
  if (!offer && available.length === 1) return available[0].id

  return undefined
}

function resolveFirstBotAccount(
  available: RuntimeInstance[],
  selection: string | undefined,
  offer: CloudSelection | undefined,
) {
  const managed = Boolean(offer && selection === offer.connectionId)
  const active = available.find((item) => item.id === selection)
  const runtimeId = active?.apiKeyOf?.runtimeId ?? active?.id
  const connectionId = active?.apiKeyOf?.connectionId
  const missing = Boolean(selection && !active && !managed)

  return { managed, active, runtimeId, connectionId, missing }
}

function isCreateDisabled({
  missing,
  runtimesLoading,
  hasActive,
  failed,
  control,
}: {
  missing: boolean
  runtimesLoading: boolean
  hasActive: boolean
  failed: boolean
  control: ModelControl
}) {
  if (missing || runtimesLoading) return true

  return hasActive && (failed || control.loading || control.saving)
}

function buildFirstBotSetup({
  name,
  look,
  pick,
  hasActive,
  managedOffer,
}: {
  name: string
  look: Look
  pick: SessionConfigPick
  hasActive: boolean
  managedOffer: CloudSelection | undefined
}): FirstBotSetup {
  return {
    name,
    avatar: firstAvatar(look),
    ...(hasActive ? { initialSessionConfig: pick } : {}),
    ...(managedOffer ? { managedOffer } : {}),
  }
}

export function CreateFirstBot({
  teamId,
  onFinish,
}: {
  teamId: string
  onFinish: (id?: string, bot?: FirstBotSetup, connectionId?: string) => void
}) {
  const accounts = useFirstChatRuntimes(teamId)
  const { available, runtimes, cloud, offer } = accounts
  const [pending, setPending] = useState<FirstBotSetup>()
  const [selection, setSelection] = useState<string>()
  const [pick, setPick] = useState<SessionConfigPick>({})
  const choose = (id: string) => {
    setSelection(id)
    setPick({})
  }
  const add = useAddAgent(teamId, choose, available)
  const loadingAccounts = runtimes.isLoading || cloud.isLoading
  // A refresh must not silently replace the account the user saw.
  const defaultSelection =
    selection === undefined
      ? initialFirstBotSelection(available, offer, loadingAccounts)
      : undefined

  if (defaultSelection !== undefined) setSelection(defaultSelection)
  const { managed, active, runtimeId, connectionId, missing } = resolveFirstBotAccount(
    available,
    selection,
    offer,
  )
  const control = useRuntimeModelConfig(
    teamId,
    runtimeId,
    pick,
    setPick,
    connectionId,
    true,
    accountRevision(active),
  )
  const failed = Boolean(control.error) || control.data?.status === 'offline'
  const managedOffer = managed ? offer : undefined
  const picker = (
    <FirstBotPicker
      teamId={teamId}
      add={add}
      accounts={accounts}
      managed={managed}
      active={active}
      failed={failed}
      control={control}
      missing={missing}
      onChoose={choose}
    />
  )

  return (
    <>
      <FirstBot
        picker={picker}
        onDefer={(name, look) => onFinish(undefined, { name, avatar: firstAvatar(look) })}
        disabled={isCreateDisabled({
          missing,
          runtimesLoading: loadingAccounts || Boolean(pending),
          hasActive: Boolean(active),
          failed,
          control,
        })}
        connected={Boolean(active) || managed}
        managed={managed}
        onCreate={({ name, look, message }) => {
          const bot = buildFirstBotSetup({
            name,
            look,
            pick,
            hasActive: Boolean(active),
            managedOffer,
          })

          if (!managedOffer) return onFinish(runtimeId, bot, connectionId)
          const setup = { ...bot, firstMessage: message }

          if (cloud.data?.offer?.accepted) onFinish(undefined, setup)
          else setPending(setup)
        }}
      />
      {pending && cloud.data && (
        <CloudNotice
          teamId={teamId}
          summary={cloud.data}
          close={() => setPending(undefined)}
          onAccepted={() => onFinish(undefined, pending)}
        />
      )}
    </>
  )
}
