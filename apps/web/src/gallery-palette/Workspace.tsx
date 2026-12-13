import { useState } from 'react'

import { AgentPanel } from '../components/agent/AgentPanel'
import { ChannelPane } from '../components/channels/ChannelPane'
import { Sidebar, SidebarToggleButton } from '../components/Sidebar'
import { toast } from '../components/ui/toast'
import { BOT, DM, GROUP, TEAM, TEAM_INFO, USER } from '../gallery-secondary-sidebar/fixtures'

function sampleOnly() {
  toast.success('Sample workspace', 'This action is unavailable in the gallery.')

  return true
}

export function Workspace({ session, select }: { session: string; select: (id: string) => void }) {
  const [collapsed, setCollapsed] = useState(false)
  const channel = session === DM || session === GROUP
  const open = (id: string) => {
    if (id === BOT) select(DM)
    else if (id.startsWith('gallery-')) select(id)
    else sampleOnly()
  }

  return (
    <div className="relative flex h-full min-h-0 overflow-hidden bg-surface-canvas">
      <div className="hidden shrink-0 md:flex">
        <Sidebar
          scope={{ kind: 'team', teamId: TEAM }}
          active={`agent-session:${session}`}
          agentSessionId={session}
          user={USER}
          teamSegment={{ label: TEAM_INFO.name }}
          onSelect={(key) => open(key.replace(/^agent-session:/, ''))}
          onLogout={sampleOnly}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed(!collapsed)}
        />
      </div>
      {collapsed && (
        <SidebarToggleButton
          collapsed
          onClick={() => setCollapsed(false)}
          className="mt-2 ml-1 hidden md:flex"
        />
      )}
      <div className="workspace-desk relative flex min-w-0 flex-1">
        <main
          data-workspace-focus-surface="session"
          className="workspace-content-surface relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
        >
          {channel ? (
            <ChannelPane
              key={session}
              teamId={TEAM}
              channelId={session}
              user={USER}
              onOpenSession={open}
              onOpenTask={open}
              onOpenNgertiinLink={sampleOnly}
            />
          ) : (
            <AgentPanel
              key={session}
              variant="page"
              open
              teamId={TEAM}
              userName={USER.name}
              sessionId={session}
              focusComposerOnOpen={false}
              isTeamAdmin
              onSessionChange={(id) => {
                if (id && id !== session) open(id)
              }}
              onOpenNgertiinLink={sampleOnly}
              onOpenAgentSettings={sampleOnly}
            />
          )}
        </main>
      </div>
    </div>
  )
}
