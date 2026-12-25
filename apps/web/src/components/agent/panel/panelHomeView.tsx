import { useState } from 'react'

import { useCodeHost } from '../../../app/workspace/code/CodeContext'
import { useThisComputer } from '../../../hooks/useThisComputer.ts'
import { t } from '../../../i18n'
import { agentTier } from '../../../lib/agentName'
import { accountRevision } from '../../../lib/providerPresentation'
import {
  pickNextTaskAgent,
  projectMatchesRuntime,
  projectName,
  useNextRegisteredProject,
} from '../../../lib/taskProjects'
import { firstChatIssue } from '../../../views/onboarding/setup/firstChatIssue'
import { CodeDraftAttempts } from '../../code/CodeAttempts'
import { CodeProjectPicker } from '../../code/CodeProjectPicker'
import { ConfirmAttempts } from '../../code/ConfirmAttempts'
import { toast } from '../../ui/toast'

import { AgentHomePage } from './AgentHomePage'
import { ChatColumn } from './ChatColumn'
import { codeDraftIssue } from './codeDraftIssue'
import { Composer } from './Composer'
import { newChatDraftKey } from './composerDrafts'
import { Welcome } from './homeAnimation'
import { ModelSelector } from './ModelSelector'
import { ProjectCheckoutControl } from './ProjectCheckoutControl'
import { draftRuntimeSetup, runtimeControlSendBlock } from './runtimeControlSignOut'
import { useAddAgent } from './useAddAgent'
import { useRuntimeModelConfig } from './useRuntimeModelConfig'
import { useTaskProject } from './useTaskProject'

import type { PanelViewCtx } from './ctx'
import type { ReactNode } from 'react'

type HomeProps = { c: PanelViewCtx; home: ReturnType<typeof useHome>; projectControl?: ReactNode }

/** The project a new chat starts in, and the runtimes that can work there. */
function useHomeProject(c: PanelViewCtx) {
  const projectComputer = useThisComputer()
  const project = useTaskProject(c, projectComputer)
  const host = useCodeHost()
  const legacy = useNextRegisteredProject(c.teamId)
  const registered = host ? host.project : legacy
  const projectRuntimes = registered
    ? c.newConversationOptions.filter(
        (agent) => agent.kind === 'local' && projectMatchesRuntime(registered, agent),
      )
    : c.newConversationOptions
  const draft = host?.draft
  const compare = draft?.models?.length
  const assigned = Boolean(draft?.bot)

  return { projectComputer, project, host, registered, projectRuntimes, compare, assigned }
}

function useHomeRuntime(c: PanelViewCtx, home: ReturnType<typeof useHomeProject>) {
  const { teamId, newConversationOptions: catalog, selectConversationRuntime } = c
  const { host, registered, projectRuntimes, projectComputer, compare, assigned } = home
  const accounts = registered ? undefined : projectRuntimes
  const addAgent = useAddAgent(teamId, selectConversationRuntime, accounts)
  // The draft stays in the composer while setup runs over it.
  const setup = draftRuntimeSetup(
    projectRuntimes,
    c.runtimeInstancesLoading,
    c.runtimeInstancesError,
    host?.draft && registered && !assigned && !compare
      ? { computer: registered.computer, here: projectComputer, catalog }
      : undefined,
  )
  const onConnectAgent = setup === 'runtime' ? addAgent.control.onAddAgent : undefined
  const runtimeControl = {
    teamId,
    canUpdateTeamAgents: c.isTeamAdmin,
    value: c.newConversationAgent,
    options: projectRuntimes,
    quotas: c.runtimeQuotas,
    lockedComputer: registered && {
      label: projectRuntimes[0]?.local?.deviceLabel ?? registered.computer.deviceId,
    },
    onSelect: (runtimeId: string) => {
      const agent = catalog.find((instance) => instance.id === runtimeId)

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
    loading: c.runtimeInstancesLoading,
    error: c.runtimeInstancesError,
    onSettings: c.onOpenAgentSettings,
    ...addAgent.control,
    onConnectAgent,
    setupIssue:
      onConnectAgent && !registered
        ? firstChatIssue(c.runtimeInstances, undefined, 'workspace')
        : undefined,
  }

  return { addAgentDialog: addAgent.dialog, setup, onConnectAgent, runtimeControl }
}

function useHome(c: PanelViewCtx) {
  const [confirmation, setConfirmation] = useState<{ draftId: string; prompt: string }>()
  const project = useHomeProject(c)
  const runtime = useHomeRuntime(c, project)
  const { newConversationAgent, newConversationSessionConfig: pick } = c
  const host = c.newConversationRuntime
  const account = newConversationAgent?.apiKeyOf
  // An agent still starting, or waiting for its Computer, has no models to report yet.
  const modelRuntimeId =
    host?.status === 'active' && !host.starting && !host.computerPending ? host.id : undefined
  const modelControl = useRuntimeModelConfig(
    c.teamId,
    modelRuntimeId,
    pick,
    c.pickNewConversationSessionConfig,
    account?.connectionId,
    project.host?.projectOnline,
    accountRevision(newConversationAgent),
  )
  const issue = codeDraftIssue(
    project.host,
    modelRuntimeId
      ? runtimeControlSendBlock(runtime.runtimeControl)
      : t('Choose a Bot with an available connection on this computer.'),
    modelControl,
    pick,
    runtime.setup === 'project',
  )
  const newConversationModelControl = !account?.managed && modelRuntimeId && (
    <ModelSelector control={modelControl} disabled={false} hero={c.variant === 'page'} />
  )

  const attempt = !project.assigned && c.homeShown ? confirmation : undefined

  return { ...project, ...runtime, issue, newConversationModelControl, attempt, setConfirmation }
}

/** What both homes' composers share. A Bot brings its own credentials, runtime and permissions. */
function composerControls(c: PanelViewCtx, { assigned, issue }: HomeProps['home']) {
  return {
    onStop: c.stopActive,
    launchBlock: issue.reason,
    credentialSelector: assigned ? undefined : c.visibleHomeCredentialSelector,
    bypassControl: assigned
      ? undefined
      : { active: c.defaultPermissionMode === 'bypass', onSelect: c.selectDefaultPermissionMode },
    onSeedConsumed: c.onPromptConsumed,
    dropRegisterRef: c.homeDropRef,
    draftKey: newChatDraftKey(c.teamId, c.newChatDraftId),
  }
}

function HomeProjectControl({ c, home }: HomeProps) {
  const { host, registered, setup, issue, attempt } = home
  const { teamId } = c

  if (!teamId) return null

  return (
    <>
      {host?.draft ? (
        <CodeProjectPicker
          teamId={teamId}
          host={host}
          localAlternative={setup === 'project' ? home.projectComputer : null}
          issue={issue.refreshing ? undefined : issue.reason}
          resetModel={issue.reset ? () => c.pickNewConversationSessionConfig({}) : undefined}
        />
      ) : (
        registered && !host && <ProjectCheckoutControl teamId={teamId} project={registered} />
      )}
      {registered && host?.draft && attempt?.draftId === host.draft.id && (
        <ConfirmAttempts
          teamId={teamId}
          draft={host.draft}
          options={home.projectRuntimes}
          project={registered}
          prompt={attempt.prompt}
          permissionMode={c.defaultPermissionMode}
          credentialAccess={c.newConversationCredentialAccess}
          close={() => home.setConfirmation(undefined)}
        />
      )}
    </>
  )
}

function PageHome({ c, home, projectControl }: HomeProps) {
  const { host, registered, compare, assigned } = home
  const ownRuntime = assigned || Boolean(compare)

  return (
    <AgentHomePage
      {...composerControls(c, home)}
      onOpenNgertiinLink={c.onOpenNgertiinLink}
      isTeamAdmin={c.isTeamAdmin}
      onOpenConversation={(sessionId, title) => void c.openConversation(sessionId, title)}
      newChatRequest={c.newChatRequest}
      shown={c.homeShown}
      userName={c.userName}
      project={host ? registered?.rootPath : home.project}
      projectTitle={registered?.name}
      projectControl={projectControl}
      onSend={(text, filePaths, mentions) => {
        if (!host?.draft || !compare)
          return c.sendInActive(text, filePaths, undefined, undefined, mentions)
        if (!registered) toast.error(t('Choose a project'))
        else if (filePaths.length || mentions?.length)
          toast.error(
            t(
              'Use a text prompt for parallel tasks. Add files and mentions to the individual tasks.',
            ),
          )
        else if (text.trim()) home.setConfirmation({ draftId: host.draft.id, prompt: text })

        return false
      }}
      runtimeControl={ownRuntime ? undefined : home.runtimeControl}
      newConversationModelControl={ownRuntime ? null : home.newConversationModelControl}
      // The page keeps both views mounted; only the one on screen takes a seed, or it is sent twice.
      pendingSeed={c.homeShown ? c.pendingPromptReady : null}
      autoFocusComposer={c.autoFocusComposer}
      teamId={c.teamId}
    />
  )
}

function SidebarHome({ c, home, projectControl }: HomeProps) {
  const { project, registered, setup, onConnectAgent, assigned } = home

  return (
    <>
      {setup !== 'project' && (
        <Welcome
          onPick={(prompt) => (onConnectAgent ? onConnectAgent() : c.startChatWith(prompt))}
        />
      )}
      <ChatColumn sidebar={c.isSidebarMode}>
        {project && (
          <p className="mb-2 text-xs text-secondary">
            {t('New task in {name}', { name: registered?.name ?? projectName(project) })}
          </p>
        )}
        {projectControl}
        <Composer
          {...composerControls(c, home)}
          newChat
          onSend={(text, filePaths, mentions) =>
            c.sendInActive(text, filePaths, undefined, undefined, mentions)
          }
          runtimeControl={assigned ? undefined : home.runtimeControl}
          newConversationModelControl={home.newConversationModelControl}
          pendingSeed={c.pendingPromptReady}
          sidebar={c.isSidebarMode}
          mentionScope={c.teamId ? { teamId: c.teamId } : undefined}
        />
      </ChatColumn>
    </>
  )
}

export function PanelHomePage({ c }: { c: PanelViewCtx }) {
  const { teamId } = c
  const home = useHome(c)
  const { host, registered } = home

  if (teamId && host?.draft?.comparisonId && registered && c.homeShown)
    return (
      <CodeDraftAttempts
        teamId={teamId}
        projectId={registered.id}
        groupId={host.draft.comparisonId}
        name={registered.name}
        next={host.advance}
        open={(id) => host.selectTask?.(id)}
      />
    )
  const projectControl =
    teamId && (host?.draft || registered) ? <HomeProjectControl c={c} home={home} /> : undefined

  return (
    <>
      {home.addAgentDialog}
      {c.variant === 'page' ? (
        <PageHome c={c} home={home} projectControl={projectControl} />
      ) : (
        <SidebarHome c={c} home={home} projectControl={projectControl} />
      )}
    </>
  )
}
