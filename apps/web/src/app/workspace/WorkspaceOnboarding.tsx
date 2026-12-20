import { useMutation, useQueryClient } from '@tanstack/react-query'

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
      const settings = await client.query(proactiveSettingsQuery(teamId))
      const { dmChannelId, chiefRevision } = settings

      if (
        dmChannelId &&
        (runtimeId || firstBot) &&
        settings.status === 'setup' &&
        (!settings.setupRuntimeId || firstBot)
      ) {
        try {
          // Wait for admission only. The reply streams into the open chat.
          await startChiefIntroduction(
            teamId,
            chiefRevision,
            runtimeId,
            providerConnectionId,
            firstBot,
          )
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
