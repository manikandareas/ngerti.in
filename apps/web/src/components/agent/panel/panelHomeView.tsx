import { codeDraftIssue } from './codeDraftIssue'
import { useTaskProject } from './useTaskProject'
import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { CodeProjectPicker } from '../../code/CodeProjectPicker'
import { useState } from 'react'
import { ComparePicker } from '../../code/CodeModelCompare'
import { ConfirmAttempts } from '../../code/ConfirmAttempts'
import { CodeAttempts } from '../../code/CodeAttempts'
import { Button } from '../../ui/button'
import { toast } from '../../ui/toast'
import { useThisComputer } from '../../../hooks/useThisComputer.ts'
import { t } from '../../../i18n'
import { agentName, agentTier } from '../../../lib/agentName'
import {
  pickNextTaskAgent,
  projectMatchesRuntime,
  projectName,
  useNextRegisteredProject,
} from '../../../lib/taskProjects'
import { openAgentSetup } from '../../../views/onboarding/setup/agentSetupStore'
import { AgentHomePage } from './AgentHomePage'
import { ChatColumn } from './ChatColumn'
import { Composer } from './Composer'
import { newChatDraftKey } from './composerDrafts'
import { Welcome } from './homeAnimation'
import { useLocalSessionImport } from './importLocalSession'
import { ModelSelector } from './ModelSelector'
import { ProjectCheckoutControl } from './ProjectCheckoutControl'
import { noAgentToRun, runtimeControlSendBlock } from './runtimeControlSignOut'
import { useAddAgent } from './useAddAgent'
import { useRuntimeModelConfig } from './useRuntimeModelConfig'
import type { PanelViewCtx } from './ctx'

export function PanelHomePage({ c }: { c: PanelViewCtx }) {
  const {
    autoFocusComposer,
    defaultPermissionMode,
    homeDropRef,
    isTeamAdmin,
    newConversationRuntime,
    newConversationSessionConfig,
    pickNewConversationSessionConfig,
    newConversationAgent,
    newConversationOptions,
    runtimeInstancesLoading,
    runtimeInstancesError,
    runtimeQuotas,
    onOpenAgentSettings,
    selectConversationRuntime,
    isSidebarMode,
    onPromptConsumed,
    pendingPromptReady,
    selectDefaultPermissionMode,
    sendInActive,
    startChatWith,
    stopActive,
    teamId,
    variant,
    visibleHomeCredentialSelector,
  } = c
  const draftKey = newChatDraftKey(teamId, c.newChatDraftId)
  const projectComputer = useThisComputer()
  const project = useTaskProject(c, projectComputer)
  const host = useCodeHost()
  const legacy = useNextRegisteredProject(teamId)
  const registered = host ? host.project : legacy
  const [confirmation, setConfirmation] = useState<{ draftId: string; prompt: string }>()
  const projectRuntimes = registered
    ? newConversationOptions.filter(
        (agent) => agent.kind === 'local' && projectMatchesRuntime(registered, agent),
      )
    : newConversationOptions
  const compare = host?.draft?.models?.length
  const assigned = !!host?.draft?.bot
  const lockedComputer = registered
    ? {
        label: projectRuntimes[0]?.local?.deviceLabel ?? registered.computer.deviceId,
      }
    : undefined
  const addAgent = useAddAgent(teamId, selectConversationRuntime)
  const { importSession } = useLocalSessionImport({
    teamId,
    runtime: newConversationRuntime,
    openConversation: c.openConversation,
  })

  // The draft stays in the composer while setup runs over it.
  const onConnectAgent = noAgentToRun(
    projectRuntimes,
    runtimeInstancesLoading,
    runtimeInstancesError,
  )
    ? () => openAgentSetup(teamId)
    : undefined

  const runtimeControl = {
    teamId,
    canUpdateTeamAgents: isTeamAdmin,
    value: newConversationAgent,
    options: projectRuntimes,
    quotas: runtimeQuotas,
    lockedComputer,
    onSelect: (runtimeId: string) => {
      const agent = newConversationOptions.find((instance) => instance.id === runtimeId)

      if (!host)
        pickNextTaskAgent(
          teamId,
          !agent ||
            (agent.kind === 'local' &&
              (registered
                ? projectMatchesRuntime(registered, agent)
                : agentTier(agent, projectComputer) === 'local')),
        )
      selectConversationRuntime(runtimeId)
    },
    loading: runtimeInstancesLoading,
    error: runtimeInstancesError,
    onSettings: onOpenAgentSettings,
    ...addAgent.control,
    onConnectAgent,
  }
  // A local agent still starting has no models to report yet.
  const modelRuntimeId =
    newConversationRuntime?.status === 'active' && !newConversationRuntime.starting
      ? newConversationRuntime.id
      : undefined
  const modelControl = useRuntimeModelConfig(
    teamId,
    modelRuntimeId,
    newConversationSessionConfig,
    pickNewConversationSessionConfig,
    newConversationAgent?.apiKeyOf?.connectionId,
  )
  const newConversationModelControl = modelRuntimeId && newConversationRuntime && (
    <ModelSelector control={modelControl} disabled={false} hero={variant === 'page'} />
  )

  const draftModels = modelControl.data?.options.find((option) => option.kind === 'model')?.options
  const issue = codeDraftIssue(
    host,
    modelRuntimeId
      ? runtimeControlSendBlock(runtimeControl)
      : t('Choose a Bot with an available connection on this computer.'),
    modelControl,
    newConversationSessionConfig,
  )
  const projectControl =
    teamId && (host?.draft || registered) ? (
      <>
        {host?.draft && (
          <CodeProjectPicker
            teamId={teamId}
            host={host}
            issue={issue.refreshing ? undefined : issue.reason}
            resetModel={issue.reset ? () => pickNewConversationSessionConfig({}) : undefined}
            runtimeLabel={
              newConversationAgent ? agentName(newConversationAgent, projectComputer) : undefined
            }
          />
        )}
        <div className="mb-2 flex flex-wrap items-start gap-x-2 gap-y-1">
          {registered && <ProjectCheckoutControl teamId={teamId} project={registered} />}
          {!assigned && registered && host?.draft && (
            <ComparePicker
              teamId={teamId}
              key={host.draft.id + registered.id}
              project={registered}
              draft={host.draft}
              host={host}
              current={newConversationAgent?.id}
              options={projectRuntimes}
            />
          )}
        </div>
        {!assigned &&
          registered &&
          host?.draft &&
          confirmation?.draftId === host.draft.id &&
          c.homeShown && (
            <ConfirmAttempts
              teamId={teamId}
              draft={host.draft}
              options={projectRuntimes}
              project={registered}
              prompt={confirmation.prompt}
              permissionMode={defaultPermissionMode}
              credentialAccess={c.newConversationCredentialAccess}
              close={() => setConfirmation(undefined)}
            />
          )}
      </>
    ) : undefined
  const bypassControl = {
    active: defaultPermissionMode === 'bypass',
    onSelect: selectDefaultPermissionMode,
  }

  if (teamId && host?.draft?.comparisonId && registered && c.homeShown)
    return (
      <div className="min-w-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto grid max-w-4xl gap-3 pt-8">
          <div className="flex items-center justify-between gap-1">
            <strong>{registered.name}</strong>
            <Button size="sm" variant="secondary" onClick={host.advance}>
              {t('Next draft')}
            </Button>
          </div>
          <CodeAttempts
            teamId={teamId}
            projectId={registered.id}
            groupId={host.draft.comparisonId}
            open={(id) => host.selectTask?.(id)}
          />
        </div>
      </div>
    )

  return variant === 'page' ? (
    <>
      {addAgent.dialog}
      <AgentHomePage
        onOpenNgertiinLink={c.onOpenNgertiinLink}
        onImportSession={host ? undefined : importSession}
        isTeamAdmin={isTeamAdmin}
        onOpenConversation={(sessionId, title) => void c.openConversation(sessionId, title)}
        newChatRequest={c.newChatRequest}
        shown={c.homeShown}
        userName={c.userName}
        project={host ? registered?.rootPath : project}
        projectTitle={registered?.name}
        projectControl={projectControl}
        onSend={(text, filePaths, mentions) => {
          if (host?.draft && compare) {
            if (!registered) toast.error(t('Choose a project'))
            else if (filePaths.length || mentions?.length)
              toast.error(
                t(
                  'Use a text prompt for parallel tasks. Add files and mentions to the individual tasks.',
                ),
              )
            else if (text.trim()) setConfirmation({ draftId: host.draft.id, prompt: text })

            return false
          }

          return sendInActive(text, filePaths, undefined, undefined, mentions)
        }}
        onStop={stopActive}
        launchBlock={issue.reason}
        credentialSelector={assigned ? undefined : visibleHomeCredentialSelector}
        runtimeControl={assigned || compare ? undefined : runtimeControl}
        draftModels={draftModels}
        newConversationModelControl={compare ? null : newConversationModelControl}
        bypassControl={assigned ? undefined : bypassControl}
        // The page keeps both views mounted; only the one on screen takes a seed, or it is sent twice.
        pendingSeed={c.homeShown ? pendingPromptReady : null}
        onSeedConsumed={onPromptConsumed}
        autoFocusComposer={autoFocusComposer}
        dropRegisterRef={homeDropRef}
        teamId={teamId}
        draftKey={draftKey}
      />
    </>
  ) : (
    <>
      {addAgent.dialog}
      <Welcome onPick={(prompt) => (onConnectAgent ? onConnectAgent() : startChatWith(prompt))} />
      <ChatColumn sidebar={isSidebarMode}>
        {project && (
          <p className="mb-2 text-xs text-secondary">
            {t('New task in {name}', { name: registered?.name ?? projectName(project) })}
          </p>
        )}
        {projectControl}
        <Composer
          newChat
          onSend={(text, filePaths, mentions) =>
            sendInActive(text, filePaths, undefined, undefined, mentions)
          }
          onStop={stopActive}
          launchBlock={issue.reason}
          credentialSelector={assigned ? undefined : visibleHomeCredentialSelector}
          runtimeControl={assigned ? undefined : runtimeControl}
          draftModels={draftModels}
          newConversationModelControl={newConversationModelControl}
          bypassControl={assigned ? undefined : bypassControl}
          pendingSeed={pendingPromptReady}
          onSeedConsumed={onPromptConsumed}
          sidebar={isSidebarMode}
          dropRegisterRef={homeDropRef}
          draftKey={draftKey}
          onImportSession={importSession}
          mentionScope={teamId ? { teamId } : undefined}
        />
      </ChatColumn>
    </>
  )
}
