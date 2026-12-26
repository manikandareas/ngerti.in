import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef } from 'react'

import { api } from '../../api'
import { proactiveSettingsQuery, startChiefIntroduction } from '../../api/proactive'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { OnboardingFlow } from '../../views/onboarding/OnboardingFlow'

import type { FirstBotSetup } from '../../api/proactive'
import type { OnboardingFlowProps } from '../../views/onboarding/OnboardingFlow'

type Props = Omit<OnboardingFlowProps, 'onFinish'> & {
  onOpen: (teamId: string | null, channelId?: string) => void
}

/** Only a real onboarding completion opens the owner's private Bot chat. */
export function WorkspaceOnboarding({ onOpen, ...props }: Props) {
  const client = useQueryClient()
  const retry = useRef<{ request: string; id: string; selectionId: string }>(undefined)
  const landing = useMutation({
    mutationFn: async ({
      teamId,
      runtimeId,
      firstBot,
      providerConnectionId,
    }: {
      teamId: string
      runtimeId?: string
      firstBot?: FirstBotSetup
      providerConnectionId?: string
    }) => {
      // The same owner-scoped lookup as the sidebar provisions the Bot and its DM.
      const query = proactiveSettingsQuery(teamId)
      const settings = await client.query(
        firstBot?.firstMessage ? { ...query, staleTime: 0 } : query,
      )
      const { dmChannelId, chiefRevision } = settings

      const message = firstBot?.firstMessage
      const offer = firstBot?.managedOffer

      if (message && offer) {
        if (!dmChannelId) throw new Error(t('Could not open your Bot chat'))
        const request = JSON.stringify([teamId, dmChannelId, chiefRevision, firstBot])
        let attempt = retry.current

        if (attempt?.request !== request) {
          if (settings.status !== 'setup' || settings.setupRuntimeId)
            throw new Error(t('This selection changed. Close and review the latest details.'))
          await startChiefIntroduction(teamId, chiefRevision, {
            firstBot,
            expectedSelectionId: settings.managedOffer?.selectionId,
          })
          const saved = await client.query({ ...query, staleTime: 0 })
          const selected = saved.managedOffer

          if (
            saved.dmChannelId !== dmChannelId ||
            saved.chiefRevision !== chiefRevision ||
            selected?.connectionId !== offer.connectionId ||
            selected.version !== offer.version ||
            selected.revision !== offer.revision
          )
            throw new Error(t('This selection changed. Close and review the latest details.'))
          attempt = { request, id: crypto.randomUUID(), selectionId: selected.selectionId }
          retry.current = attempt
        }
        // Reuse both identifiers if the admission receipt was lost.
        await api.agentPostChannelMessage(
          dmChannelId,
          teamId,
          message,
          attempt.id,
          undefined,
          undefined,
          undefined,
          attempt.selectionId,
        )
        void client.invalidateQueries({ queryKey: ['cloud', teamId] })
        void client.invalidateQueries({ queryKey: queryKeys.proactive(teamId) })
        void client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })

        return dmChannelId
      }

      if (
        dmChannelId &&
        (runtimeId || firstBot) &&
        settings.status === 'setup' &&
        (!settings.setupRuntimeId || firstBot)
      ) {
        try {
          // Wait for admission only. The reply streams into the open chat.
          await startChiefIntroduction(teamId, chiefRevision, {
            runtimeId,
            providerConnectionId,
            firstBot,
            expectedSelectionId: settings.managedOffer?.selectionId,
          })
          void client.invalidateQueries({ queryKey: queryKeys.proactive(teamId) })
          void client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
        } catch (error) {
          if (firstBot) throw error
          // Leave the runtime picker available in this same DM.
          toast.apiError(t('Could not start the introduction'), error)
        }
      }

      return dmChannelId
    },
  })

  function finish(
    teamId: string | null,
    runtimeId?: string,
    firstBot?: FirstBotSetup,
    providerConnectionId?: string,
  ) {
    if (!teamId || props.dismissable) return onOpen(teamId)
    if (landing.isPending) return
    landing.mutate(
      { teamId, runtimeId, firstBot, providerConnectionId },
      {
        onSuccess: (channelId) => onOpen(teamId, channelId),
        onError: (error) => {
          toast.apiError(t('Could not open your Bot chat'), error)
          if (!firstBot) onOpen(teamId)
        },
      },
    )
  }

  return (
    <>
      <div inert={landing.isPending} aria-busy={landing.isPending}>
        <OnboardingFlow
          {...props}
          onCreateWorkspace={async (name) => {
            const team = await props.onCreateWorkspace(name)

            if (!props.dismissable) {
              void client.query(proactiveSettingsQuery(team.id)).catch(() => {
                // Completion retries this lookup if the workspace is still being provisioned.
              })
            }

            return team
          }}
          onFinish={finish}
        />
      </div>
      {landing.isPending && (
        <div
          role="status"
          className="fixed inset-x-0 bottom-5 z-50 text-center text-[13px] text-secondary"
        >
          {landing.isPaused ? t('Waiting for a connection…') : t('Opening your chat…')}
        </div>
      )}
    </>
  )
}
