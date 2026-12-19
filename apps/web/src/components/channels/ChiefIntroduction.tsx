import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'

import { startChiefIntroduction } from '../../api/proactive'
import { t } from '../../i18n'
import { usable } from '../../lib/agentName'
import { queryKeys } from '../../lib/query/keys'
import { FirstChatRuntimeSelect } from '../../views/onboarding/setup/FirstChatRuntimeSelect'
import { LocalAgentSetupCards } from '../../views/onboarding/setup/LocalAgentsStep'
import { newChatChoiceKey, readNewChatChoice } from '../agent/panel/newChatChoice'
import { useNewConversationRuntime } from '../agent/panel/useNewConversationRuntime'
import { Modal } from '../Modal'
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
  const [connecting, setConnecting] = useState(false)
  const { newConversationOptions, runtimeInstancesLoading } = useNewConversationRuntime(teamId)
  const [selection, select] = useState<string>()
  const [busy, setBusy] = useState(false)
  const attempted = useRef('')
  const options = newConversationOptions.filter(
    (instance) => !instance.local?.shared && !instance.deletion,
  )
  const saved = readNewChatChoice(newChatChoiceKey(teamId))?.runtimeId
  const bound = settings.setupRuntimeId
  const active = options.find((option) =>
    bound
      ? (option.apiKeyOf?.runtimeId ?? option.id) === bound &&
        option.apiKeyOf?.connectionId === settings.setupConnectionId
      : option.id === (selection ?? saved),
  )
  const runtimeId = active?.apiKeyOf?.runtimeId ?? active?.id
  const providerConnectionId = active?.apiKeyOf?.connectionId
  const ready = Boolean(active && usable(active))
  const key = [teamId, settings.chiefRevision, runtimeId, providerConnectionId].join('/')
  const introduce = useCallback(
    async (runtimeId: string, providerConnectionId?: string) => {
      if (busy) return
      setBusy(true)
      try {
        await startChiefIntroduction(
          teamId,
          settings.chiefRevision,
          runtimeId,
          providerConnectionId,
        )
        await client.invalidateQueries({ queryKey: queryKeys.proactive(teamId) })
        void client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
      } catch (error) {
        toast.apiError(t('Could not start the introduction'), error)
      } finally {
        setBusy(false)
      }
    },
    [busy, client, settings.chiefRevision, teamId],
  )

  useEffect(() => {
    // A recent chat can suggest a picker option. Only an existing Chief binding
    // authorizes retrying the introduction automatically when it reconnects.
    if (bound && ready && runtimeId && !busy && attempted.current !== key) {
      attempted.current = key
      void introduce(runtimeId, providerConnectionId)
    }
  }, [ready, bound, key, busy, runtimeId, providerConnectionId, introduce])
  if (runtimeInstancesLoading) return null

  return (
    <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-state-hover px-3 py-2 text-xs text-secondary">
      <p className="min-w-44 flex-1">
        {options.some(usable)
          ? t('Choose a runtime to start this private chat.')
          : t('Connect a runtime so your Bot can reply.')}
      </p>
      {connecting && (
        <Modal open title={t('Connect a runtime')} width={600} onClose={() => setConnecting(false)}>
          <div className="px-5 pb-5">
            <LocalAgentSetupCards teamId={teamId} onCloud={() => setConnecting(false)} />
          </div>
        </Modal>
      )}
      {!options.some(usable) && (
        <Button size="sm" onClick={() => setConnecting(true)}>
          {t('Connect a runtime')}
        </Button>
      )}
      {options.length > 0 && (
        <>
          <FirstChatRuntimeSelect
            runtimes={options}
            active={active}
            onValueChange={select}
            disabled={busy || Boolean(bound)}
          />
          <Button
            size="sm"
            disabled={!ready || busy}
            onClick={() => runtimeId && void introduce(runtimeId, providerConnectionId)}
          >
            {t('Start chat')}
          </Button>
        </>
      )}
    </div>
  )
}
