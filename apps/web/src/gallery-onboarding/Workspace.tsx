import { AgentAvatar } from '../components/agent/AgentAvatar'
import { AgentHomePage } from '../components/agent/panel/AgentHomePage'
import { ModelSelector } from '../components/agent/panel/ModelSelector'
import { draftRuntimeSetup } from '../components/agent/panel/runtimeControlSignOut'
import { useAddAgent } from '../components/agent/panel/useAddAgent'
import { useNewConversationRuntime } from '../components/agent/panel/useNewConversationRuntime'
import { useRuntimeModelConfig } from '../components/agent/panel/useRuntimeModelConfig'
import { ChiefIntroduction } from '../components/channels/ChiefIntroduction'
import { toast } from '../components/ui/toast'
import { teamId } from '../gallery-runtime/samples'
import { ChatPreview } from '../gallery-runtime/SessionPreview'
import { noop } from '../gallery-runtime/transport'
import { accountRevision } from '../lib/providerPresentation'
import { HomeView } from '../views/home/HomeView'

import { taskTeam } from './fixtures'

import type { PreviewSession } from './fixtures'

function NewTask() {
  const {
    newConversationAgent: value,
    newConversationOptions: options,
    newConversationRuntime,
    selectConversationRuntime: onSelect,
    newConversationSessionConfig,
    pickNewConversationSessionConfig,
    runtimeInstancesLoading: loading,
    runtimeInstancesError: error,
    runtimeQuotas: quotas,
  } = useNewConversationRuntime(taskTeam)
  const add = useAddAgent(taskTeam, onSelect, options)
  const model = useRuntimeModelConfig(
    taskTeam,
    newConversationRuntime?.id,
    newConversationSessionConfig,
    pickNewConversationSessionConfig,
    value?.apiKeyOf?.connectionId,
    true,
    accountRevision(value),
  )
  const connect = draftRuntimeSetup(options, loading, error) === 'runtime'

  return (
    <>
      {add.dialog}
      <AgentHomePage
        runtimeControl={{
          teamId: taskTeam,
          value,
          options,
          loading,
          error,
          quotas,
          onSelect,
          ...add.control,
          onConnectAgent: connect ? add.control.onAddAgent : undefined,
        }}
        newConversationModelControl={
          value && <ModelSelector hero disabled={false} control={model} />
        }
        onSend={() => {
          toast.success('Preview only. Your draft stays here.')

          return false
        }}
        onStop={noop}
      />
    </>
  )
}

export function Workspace({
  session,
  screen,
  onStarted,
}: {
  session: PreviewSession
  screen: 'intro' | 'home' | 'app' | 'task'
  onStarted: () => void
}) {
  const { bot } = session
  const label = { task: 'New Task', home: 'Home', app: bot.name, intro: bot.name }[screen]
  const active = session.active()

  function content() {
    if (screen === 'task') return <NewTask />
    if (screen === 'home')
      return <HomeView teamId={teamId} onOpenConversation={onStarted} onOpenLink={() => false} />
    if (active)
      return (
        <div className="mx-auto flex w-full max-w-[760px] flex-1 flex-col justify-end gap-5 px-5 py-6">
          <ChatPreview host={active} connection={session.connection()} bot={bot} />
        </div>
      )

    return (
      <div className="m-auto flex w-full max-w-[480px] flex-col items-center gap-4 px-5 py-8 text-center">
        <AgentAvatar agentId="bot" avatar={bot.avatar} size={84} showBadge={false} animated />
        <h1 className="max-w-full break-words text-[26px] font-semibold tracking-tight">
          {bot.name}
        </h1>
        <ChiefIntroduction teamId={teamId} settings={session.proactive()} onStarted={onStarted} />
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-surface-sheet text-main">
      <header className="flex min-h-12 items-center gap-2 border-b border-line-control px-5 text-[13px] font-medium text-secondary [.platform-darwin_&]:pl-20">
        <span className="truncate">{session.workspace()}</span>
        <span aria-hidden>/</span>
        <span className="truncate text-main">{label}</span>
      </header>
      {content()}
    </div>
  )
}
