import { clsx } from 'clsx'
import { useState } from 'react'

import { useIsChannel } from '../../components/channels/channelKind'
import { ChannelPane } from '../../components/channels/ChannelPane'
import { usePrefetchRecentChannels } from '../../components/channels/useChannel'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { useSidebarMode } from '../../components/sidebar/useSidebarMode'

import { useConversationSidebar } from './ConversationSidebarContext'
import { CORNER_TITLEBAR_CLASS, CornerSidebarToggle } from './CornerSidebarToggle'
import { WorkspaceAgentPane } from './LazyPanes'
import { SplitPaneCloseButton } from './PaneCloseButton'
import { PaneGrip } from './PaneGrip'
import { retainSessionViews } from './retainedSessionViews'
import { WorkspaceBotsStart } from './WorkspaceBotsStart'
import { useWorkspacePane } from './WorkspacePaneContext'

import type { RetainedSessionViews } from './retainedSessionViews'
import type { WorkspaceController } from './useWorkspaceController'
import type { UserInfo } from '../../types'

type SessionPaneProps = {
  ws: WorkspaceController
  user: UserInfo
  workspaceExpanded?: boolean
  onOpenTask?: (sessionId: string) => void
}

/** The open session: a channel's own view, or the agent's session as before. */
export function WorkspaceSessionPane(props: SessionPaneProps) {
  const teamId = props.ws.scope?.teamId

  return teamId ? <TeamSessionPane {...props} teamId={teamId} /> : null
}

function TeamSessionPane({
  ws,
  teamId,
  user,
  workspaceExpanded = false,
  onOpenTask,
}: SessionPaneProps & { teamId: string }) {
  const bots = useAgentSessions(teamId)
  const firstBot =
    bots.data !== undefined && !bots.data.some((row) => row.avatar && row.kind !== 'channel')

  usePrefetchRecentChannels(teamId, bots.data)
  const sessionId = ws.selectedSessionId
  const channel = useIsChannel(teamId, sessionId)

  const views = useRetainedViews(ws, teamId, channel)
  const [mode] = useSidebarMode(teamId, sessionId)
  const botsStart = mode === 0 && !sessionId && !ws.mainPageOpen
  const agentVisible = channel === false && !botsStart
  const channelVisible = channel === true

  return (
    <>
      <WorkspaceBotsStart
        key={teamId}
        visible={botsStart}
        loaded={bots.data !== undefined}
        firstBot={firstBot}
        teamId={teamId}
        onOpen={(id) => ws.workspaceActions.selectSession(id, { teamId })}
      />
      {views.agent && (
        <WorkspaceAgentPane
          ws={{
            ...ws,
            selectedSessionId: views.agent.sessionId,
            selectedSessionReadOnly: views.agent.readOnly,
          }}
          teamId={teamId}
          user={user}
          workspaceExpanded={workspaceExpanded}
          foreground={agentVisible}
        />
      )}
      {views.channelId && (
        <ChannelSession
          ws={ws}
          user={user}
          teamId={teamId}
          channelId={views.channelId}
          visible={channelVisible}
          workspaceExpanded={workspaceExpanded}
          onOpenTask={onOpenTask}
        />
      )}
      {channel === undefined && <div className="min-w-0 flex-1" />}
    </>
  )
}

function useRetainedViews(ws: WorkspaceController, teamId: string, channel: boolean | undefined) {
  const sessionId = ws.selectedSessionId
  const [retained, setRetained] = useState<RetainedSessionViews>({ teamId })
  const views = retainSessionViews(retained, {
    teamId,
    sessionId,
    // Returning from Code to a Flow page should not mount a hidden conversation.
    channel: ws.mainPageTab && !retained.agent && !retained.channelId ? undefined : channel,
    readOnly: ws.selectedSessionReadOnly,
  })

  if (views !== retained) setRetained(views)

  return views
}

function ChannelSession({
  ws,
  user,
  onOpenTask,
  workspaceExpanded = false,
  teamId,
  channelId,
  visible,
}: SessionPaneProps & { teamId: string; channelId: string; visible: boolean }) {
  const sidebar = useConversationSidebar()
  const cornerPane = useWorkspacePane()?.cornerPane ?? false

  return (
    <main
      data-workspace-focus-surface="session"
      inert={workspaceExpanded || !visible}
      className={clsx(
        'workspace-content-surface min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
        (sidebar?.visible ?? ws.dockOpen) && 'workspace-content-surface--leading',
        workspaceExpanded && 'workspace-content-surface--collapsed',
        ws.mainPageOpen || !visible ? 'hidden' : 'flex',
      )}
    >
      <ChannelPane
        key={`${teamId}:${channelId}`}
        teamId={teamId}
        channelId={channelId}
        visible={visible && !ws.mainPageOpen && !workspaceExpanded}
        user={user}
        grip={
          // A Bot's chat in a split closes like a task's: the pane's close, then its grip.
          <>
            <SplitPaneCloseButton />
            <PaneGrip />
          </>
        }
        titlebarLeading={<CornerSidebarToggle />}
        titlebarClassName={cornerPane ? CORNER_TITLEBAR_CLASS : undefined}
        onOpenTask={onOpenTask}
        onOpenSession={(agentId) => ws.workspaceActions.selectSession(agentId, { teamId })}
        onOpenNgertiinLink={ws.stableOpenNgertiinLinkFromChat}
        fixes={{
          isTeamAdmin: ws.currentTeam?.role === 'ADMINISTRATOR',
          onOpenAgentSettings: () => ws.openSettingsSection('workspace.computers'),
        }}
      />
    </main>
  )
}
