import { useState } from 'react'

import { usesWorkspaceClient } from '../../../workspace-client'

import { CreateFirstBot } from './CreateFirstBot'
import { ComputerReady } from './ComputerReady'
import { LocalAgentsStep } from './LocalAgentsStep'
import { SetupComplete } from './SetupComplete'

/**
 * New workspaces create their first Bot. Joining an existing team keeps the runtime handoff.
 */
export function AgentSetupFlow({
  teamId,
  onFinish,
  workspaceCreated = false,
  createFirstBot = false,
  initialDone = false,
  onStep,
}: {
  teamId?: string
  onFinish: (runtimeId?: string, firstBot?: import('../../../api/proactive').FirstBotSetup) => void
  workspaceCreated?: boolean
  createFirstBot?: boolean
  /** Open on "You're all set" (the onboarding gallery jumps straight to it). */
  initialDone?: boolean
  onStep?: (step: 'runtimes' | 'complete') => void
}) {
  const [done, setDone] = useState(initialDone)
  const Ready = usesWorkspaceClient ? ComputerReady : SetupComplete

  function showComplete(next: boolean) {
    if (onStep) onStep(next ? 'complete' : 'runtimes')
    else setDone(next)
  }

  return (
    <div className="onb-setup fixed inset-0 z-40 flex flex-col overflow-y-auto sidebar-surface px-5 pb-7 pt-12 text-main">
      {/* Same surface as the create-workspace step before it, so the window does not change colour. */}
      {/* Only the top strip drags the window, so portaled dialogs keep their clicks. */}
      <div className="titlebar-drag absolute inset-x-0 top-0 h-11" aria-hidden="true" />
      {done && createFirstBot && usesWorkspaceClient && teamId ? (
        <CreateFirstBot teamId={teamId} onBack={() => showComplete(false)} onFinish={onFinish} />
      ) : done ? (
        <Ready
          teamId={teamId}
          workspaceCreated={workspaceCreated}
          onFinish={() => onFinish()}
          onStartChat={onFinish}
          onBack={() => showComplete(false)}
        />
      ) : (
        <LocalAgentsStep
          teamId={teamId}
          onContinue={() => showComplete(true)}
          onCloud={() => onFinish()}
        />
      )}
    </div>
  )
}
