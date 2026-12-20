import { useSyncExternalStore } from 'react'

import { RuntimeModal } from '../../../components/runtime/RuntimeModal'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { usesWorkspaceClient } from '../../../workspace-client'
import { AddAgentDialog } from '../../settings/AddAgentDialog'

import { OPEN_COMPUTERS, agentSetup, openAgentSetup } from './agentSetupStore'
import { LocalAgentSetupCards } from './LocalAgentsStep'

export function AgentSetupHost() {
  const request = useSyncExternalStore(agentSetup.subscribe, agentSetup.current)

  if (request?.kind === 'runtime')
    return (
      <AddAgentDialog
        teamId={request.teamId}
        onClose={agentSetup.close}
        {...(request.box && {
          onBoxCreated: () => window.dispatchEvent(new Event(OPEN_COMPUTERS)),
          // Back to where the cloud computer was chosen, not a first step never seen.
          onBack: () => openAgentSetup(request.teamId),
        })}
      />
    )
  if (!request) return null

  return (
    <RuntimeModal
      scene="computer"
      open
      title={t('Connect account')}
      width={600}
      onClose={agentSetup.close}
    >
      <div className="space-y-5 p-5">
        {!usesWorkspaceClient && (
          <p className="text-[13px] leading-relaxed text-secondary">
            {t(
              'Use Claude Code or Codex with the subscriptions you already have. Here’s what we found on this computer.',
            )}
          </p>
        )}
        <LocalAgentSetupCards teamId={request.teamId} />
        <div className="flex justify-end">
          <Button variant="secondary" onClick={agentSetup.close}>
            {t('Done')}
          </Button>
        </div>
      </div>
    </RuntimeModal>
  )
}
