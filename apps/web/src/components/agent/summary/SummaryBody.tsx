import { ListTodo } from 'lucide-react'
import { useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'

import { usePaneId } from '../../../app/workspace/WorkspacePaneContext'
import { t } from '../../../i18n'
import { useScopedRuntimeStates } from '../../../lib/agentRuntimeStates'
import { useChatSummaryDocked } from '../../../lib/chatSummaryPanel'
import { workspaceBindingKey } from '../../../lib/projectWorkspace'
import { runtimeTurnActive } from '../../../lib/runtimeExecution'
import { Empty } from '../../secondary-sidebar/rows'
import { useAgentSessions } from '../../sidebar/agentSessions'
import { shellsFromRuntimeState } from '../panel/shells'

import { BotOverview } from './BotOverview'
import { BotSection } from './BotSection'
import { BackgroundTasksSection } from './ChatSummaryBackgroundTasks'
import { ChangesSection } from './ChatSummaryChanges'
import { ChatSummaryGoals } from './ChatSummaryGoals'
import { SummarySection } from './ChatSummaryRows'
import { changesOf, subAgentsOf } from './chatSummaryModel'
import { SubAgentsSection } from './ChatSummarySubAgents'
import { ChatSummaryTaskActions } from './ChatSummaryTaskActions'
import { summaryTriggerHome } from './chatSummaryTriggerHome'
import { ChatSummaryTriggers } from './ChatSummaryTriggers'
import { GroupHero } from './GroupHero'
import { ProjectWorkspaceSection } from './ProjectWorkspaceSection'
import { SessionInputQueue } from './SessionInputQueue'
import {
  closeOnEscape,
  panelClass,
  slotClass,
  useDismissOutside,
  useSummaryPlacement,
} from './summaryPlacement'
import { BotInstructionsSection, Skeleton, OutputsSection } from './SummarySections'
import { TaskHero } from './TaskHero'
import { useChatSummary } from './useChatSummary'

import type { Props } from './ChatSummaryPanel'
import type { SessionInputRequest } from './sessionInputRequests'

/** What this chat did and what it runs on. A block appears only when it has something. */
export function SummaryBody({
  sessionId,
  sidebarOwner,
  teamId,
  onOpenLink,
  onOpenSession,
  onOpenSideSession,
  onReferenceWorkspaceFile,
  onOpenRequest,
  requests,
  requestsLoaded,
  requestsFailed,
  lead,
  botIdentity,
  botRuntime,
  routineAction,
  access,
  label,
  groupAgents,
  groupTitle,
  groupRoutineBots,
  onClose: close,
  onDismiss: dismiss,
  closing,
  active: isActive = true,
  inline = false,
}: Props & { onClose: () => void; onDismiss: () => void; closing: boolean; active?: boolean; inline?: boolean }) {
  const paneId = usePaneId()
  const rootRef = useRef<HTMLElement>(null)
  const frameRef = useRef<HTMLSpanElement>(null)
  const docked = useChatSummaryDocked(paneId)
  const select = (request: SessionInputRequest) => {
    const { id, question, options } = request.inputRequest

    close()
    onOpenRequest(request.sessionId, { toolCallId: id, question, options })
  }
  const { loaded, conversation, threads, outputs } = useChatSummary(sessionId, teamId)
  const watchedIds = useMemo(() => [sessionId, ...threads.map((t) => t.sessionId)], [sessionId, threads])
  const runtimeStates = useScopedRuntimeStates(watchedIds)
  const originId = conversation?.projectFork?.sourceSessionId ?? conversation?.parentSessionId
  const origin = useAgentSessions(teamId).data?.find((row) => row.sessionId === originId)
  const subAgents = useMemo(() => subAgentsOf(threads, runtimeStates), [threads, runtimeStates])
  const triggerHome = summaryTriggerHome(sessionId, conversation)
  const changes = useMemo(() => changesOf(conversation?.linkedResources ?? []), [conversation?.linkedResources])
  const background = shellsFromRuntimeState(runtimeStates.get(sessionId))
  const { floating, style } = useSummaryPlacement(frameRef, false, docked)

  useDismissOutside(rootRef, dismiss, !inline && floating && !closing)

  const workspace = conversation?.isOwner === true &&
    conversation.workspace?.computer &&
    (!conversation.workspace.state || conversation.workspace.state === 'ready') && (
      <ProjectWorkspaceSection
        key={workspaceBindingKey({
          ...conversation.workspace,
          computer: conversation.workspace.computer,
        })}
        teamId={teamId}
        sessionId={sessionId}
        path={conversation.workspace.path}
        projectId={conversation.workspace.projectId}
        workspaceId={conversation.workspace.workspaceId}
        computer={conversation.workspace.computer}
        scratch={Boolean(conversation.workspace.scratchId)}
        onReference={onReferenceWorkspaceFile}
        projectFork={conversation.projectFork}
        parentSessionId={conversation.parentSessionId}
        canFork={!conversation.avatar && conversation.kind !== 'channel'}
        onOpenSession={onOpenSession}
        onOpenSideSession={onOpenSideSession}
        onOpenLink={(url) => onOpenLink(url, false)}
      />
    )
  const questions = (
    <SessionInputQueue
      compact={Boolean(botIdentity)}
      teamId={teamId}
      requests={requests}
      loaded={requestsLoaded}
      failed={requestsFailed}
      onSelect={select}
    />
  )
  const responsibilities = (
    <>
      <ChatSummaryGoals bot={Boolean(botIdentity)} teamId={teamId} sessionId={sessionId} active={isActive} />
      <ChatSummaryTriggers
        routineAction={routineAction}
        bot={Boolean(botIdentity)}
        active={isActive}
        currentChatId={sidebarOwner ?? sessionId}
        onOpenSession={onOpenSession}
        key={`${teamId}:${triggerHome}`}
        teamId={teamId}
        sessionId={triggerHome}
        runtimeId={conversation?.runtimeId}
        canCreateHeartbeat={conversation?.kind !== 'channel' && conversation?.isOwner === true}
        isPersonalLocalComputer={Boolean(
          conversation?.runtimeId?.startsWith('local_') &&
          !conversation.runtimeLabel?.toLowerCase().includes('vps') &&
          !conversation.runtimeLabel?.toLowerCase().includes('box'),
        )}
      />
    </>
  )
  const tasks = subAgents.length > 0 && (
    <SubAgentsSection subAgents={subAgents} onOpen={onOpenSession} />
  )
  const files = outputs.length > 0 && <OutputsSection files={outputs} teamId={teamId} sessionId={sessionId} />
  const working = runtimeTurnActive(runtimeStates.get(sessionId))
  const active = working || background.length > 0 || subAgents.some((task) => task.state !== 'done')

  const content = (
    <>
      {groupAgents ? (
        <>
          {inline && (
            <GroupHero
              title={groupTitle || conversation?.title || t('Group Chat')}
              agents={groupAgents}
            />
          )}
          {lead}

          <ChatSummaryGoals teamId={teamId} sessionId={sessionId} groupAgents={groupAgents} active={isActive} />
          <ChatSummaryTriggers
            onOpenSession={onOpenSession}
            key={`${teamId}:${sessionId}`}
            teamId={teamId}
            sessionId={sessionId}
            active={isActive}
            canCreateHeartbeat={Boolean(groupRoutineBots?.length)}
            groupRoutineBots={groupRoutineBots}
          />
        </>
      ) : botIdentity ? (
        <BotOverview key={sessionId} identity={botIdentity}
          settings={
            <>
              {(lead || conversation?.instructions) && (
                <SummarySection title={t('Bot')}>
                  {lead}
                  <BotInstructionsSection conversation={conversation} teamId={teamId} inline />
                </SummarySection>
              )}
              {access}
              {inline && workspace && (
                <details className="bot-card p-3">
                  <summary className="cursor-pointer text-sm text-main">{t('Workspace settings')}</summary>
                  {workspace}
                </details>
              )}
            </>
          }
        >
          {(requests.length > 0 || requestsFailed) && questions}
          {(active || tasks) && (
            <BotSection title={t('Activity')} defaultExpanded={active}>
              {working && <p role="status" className="px-2 text-xs text-secondary">{t('Working')}</p>}
              {background.length > 0 && <BackgroundTasksSection shells={background} />}
              {tasks}
            </BotSection>
          )}
          {responsibilities}
          {botRuntime}
          {!inline && (
            <BotSection title={t('Files')} defaultExpanded={outputs.length > 0}>
              {files}
              {workspace}
              {!files && !workspace && (
                <p className="px-2 text-xs text-tertiary">{loaded ? t('No files yet') : t('Loading…')}</p>
              )}
            </BotSection>
          )}
        </BotOverview>
      ) : (
        <>
          {inline && (
            <TaskHero
              teamId={teamId}
              conversation={conversation}
              origin={origin}
              working={working}
              onOpenSession={onOpenSession}
            />
          )}
          {questions}
          {!inline && conversation && (
            <ChatSummaryTaskActions conversation={conversation} teamId={teamId} />
          )}
          {workspace}
          {!inline && (
            <BotInstructionsSection
              key={sessionId}
              conversation={conversation}
              teamId={teamId}
              inline={inline}
            />
          )}
          {background.length > 0 && <BackgroundTasksSection shells={background} />}
          {responsibilities}
          {!loaded && <Skeleton />}
          {changes.length > 0 && (
            <ChangesSection sessionId={sessionId} changes={changes} onOpen={onOpenLink} />
          )}
          {tasks}
          {files}
          {loaded && !conversation && (
            <Empty
              icon={<ListTodo />}
              title={t('Nothing here yet')}
              note={t(
                'Pull requests, sub-tasks and files from this task appear here after its first reply.',
              )}
            />
          )}
        </>
      )}
    </>
  )

  if (inline)
    return (
      <div
        className="secondary-summary ssr-stack flex min-h-0 flex-1 flex-col overflow-y-auto pb-6 pt-3"
        onKeyDown={(event) => closeOnEscape(event, frameRef.current, close)}
      >
        {content}
      </div>
    )

  const panel = (
    <aside
      ref={rootRef}
      aria-label={label ?? t('Task summary')}
      inert={closing}
      onKeyDown={(event) => closeOnEscape(event, frameRef.current, close)}
      style={style}
      data-origin="top-right"
      className={panelClass(floating, closing, false)}
    >
      {content}
    </aside>
  )

  return (
    // Beside the transcript the slot's width grows and shrinks so the transcript
    // reflows with the panel. Floating, the panel is a popover under the
    // titlebar toggle, above the header's fade, so it renders at the root.
    <div className={slotClass(floating, closing, false)}>
      <span ref={frameRef} aria-hidden className="pointer-events-none absolute inset-0" />
      {floating ? createPortal(panel, document.body) : panel}
    </div>
  )
}
