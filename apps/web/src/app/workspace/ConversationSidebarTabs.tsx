import { clsx } from 'clsx'
import { Folder, Maximize2, Minimize2, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { iconButton, chip } from '../../components/secondary-sidebar/rows'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'
import { desktopTabSession } from '../../lib/sessionDesktops'

import { useConversationSidebar } from './ConversationSidebarContext'
import { category, openSidebarTool, TOOLS } from './sidebarTool'

import type { SidebarDetails } from './ConversationSidebarContext'
import type { Tool } from './sidebarTool'
import type { WorkspaceController } from './useWorkspaceController'

/** A page other than the tools, as a link from the chat opens one: Resources holds it. */
function isResource(tab: { active?: string }) {
  return category(tab.active) === 'Resources' && tab.active !== 'team.new-tab'
}

export function ConversationSidebarTabs({
  ws,
  details,
  showTool,
}: {
  ws: WorkspaceController
  details: SidebarDetails
  showTool: boolean
}) {
  const sidebar = useConversationSidebar()
  const active = showTool ? category(ws.activeTab?.active) : details.kind
  const [selection, setSelection] = useState<string>()
  const agents = details.agents
  const bot =
    agents?.find((entry) => entry.sessionId === selection)?.sessionId ?? agents?.[0]?.sessionId
  const target = details.kind === 'Group' ? bot : details.sessionId
  const { workspaceActions, activeTab } = ws

  // A restored tool tab may predate the three-tab Bot panel. Keep its session intact.
  useLayoutEffect(() => {
    if (details.kind === 'Agent' && (active === 'Terminal' || active === 'Browser'))
      sidebar?.selectDetails()
  }, [active, details.kind, sidebar])

  // No strip of dock tabs here, so a page opened from the chat replaces the one before it.
  useEffect(() => {
    if (!activeTab || !isResource(activeTab)) return
    for (const tab of ws.tabs)
      if (tab.id !== activeTab.id && isResource(tab)) workspaceActions.closeTab(tab.id)
  }, [activeTab, ws.tabs, workspaceActions])

  const selectTool = (tool: Tool, sessionId = target) =>
    openSidebarTool(ws, details, tool, sessionId)

  const botPanel = details.kind === 'Agent'
  const tabs = [
    details.kind,
    ...TOOLS,
    ...(ws.tabs.some(isResource) || (showTool && active === 'Resources')
      ? ['Resources' as const]
      : []),
  ]

  return (
    <>
      <nav
        className={
          botPanel
            ? 'flex shrink-0 items-center justify-end gap-2 px-3 pt-3 pb-1'
            : 'flex h-[42px] shrink-0 items-stretch gap-1 border-b border-line-control px-3'
        }
      >
        {!botPanel && (
          <div
            role="tablist"
            aria-label={t('Sidebar')}
            className="flex min-w-0 flex-1 gap-3 overflow-x-auto [scrollbar-width:none]"
          >
            {tabs.map((name) => (
              <button
                key={name}
                type="button"
                role="tab"
                aria-selected={active === name}
                disabled={
                  details.kind === 'Group' &&
                  !agents?.length &&
                  name !== details.kind &&
                  name !== 'Browser' &&
                  name !== 'Resources'
                }
                onClick={() => {
                  if (name === details.kind) sidebar?.selectDetails()
                  else if (name === 'Resources') {
                    const resource = ws.tabs.find(isResource)

                    details.closeDetails()
                    if (resource) workspaceActions.activateTab(resource.id, { openDock: true })
                    else workspaceActions.setDockOpen(true)
                  } else selectTool(name as Tool)
                }}
                className={clsx(
                  '-mb-px shrink-0 border-b-2 border-transparent text-[13px] whitespace-nowrap transition-colors aria-selected:border-current disabled:opacity-40',
                  active === name ? 'font-medium text-main' : 'text-tertiary hover:text-secondary',
                )}
              >
                {t(name)}
              </button>
            ))}
          </div>
        )}
        {showTool && (
          <Tooltip
            side="bottom"
            content={
              ws.workspaceDockExpanded ? t('Restore workspace panel') : t('Expand workspace panel')
            }
          >
            <button
              type="button"
              aria-label={
                ws.workspaceDockExpanded
                  ? t('Restore workspace panel')
                  : t('Expand workspace panel')
              }
              onClick={() => ws.setWorkspaceDockExpanded((value) => !value)}
              className={botPanel ? 'bot-panel-action' : clsx('self-center', iconButton)}
            >
              {ws.workspaceDockExpanded ? (
                <Minimize2 className="size-3.5" />
              ) : (
                <Maximize2 className="size-3.5" />
              )}
            </button>
          </Tooltip>
        )}
        {botPanel && (
          <button
            type="button"
            className="bot-panel-action"
            aria-label={t('Files')}
            aria-pressed={active === 'Files'}
            title={t('Files')}
            onClick={() => selectTool('Files')}
          >
            <Folder className="size-[17px]" />
          </button>
        )}
        <button
          type="button"
          aria-label={t('Close sidebar')}
          onClick={(event) => {
            const surface = event.currentTarget.closest('.workspace-conversation-surface')

            sidebar?.toggle()
            surface?.querySelector<HTMLElement>('[data-summary-toggle]')?.focus()
          }}
          className={botPanel ? 'bot-panel-action' : clsx('self-center', iconButton)}
        >
          <X className="size-4" />
        </button>
      </nav>
      {agents &&
        showTool &&
        (active === 'Files' || active === 'Computer' || active === 'Terminal') && (
          <div
            role="radiogroup"
            aria-label={t('Bot workspace')}
            className="flex shrink-0 flex-wrap gap-1.5 px-4 py-2"
          >
            {agents.map((agent) => (
              <button
                type="button"
                role="radio"
                aria-checked={
                  agent.sessionId ===
                  (active === 'Files'
                    ? (ws.activeTab?.fileSource?.sessionId ?? bot)
                    : active === 'Computer'
                      ? (desktopTabSession(ws.activeTabId ?? '') ??
                        ws.activeTab?.filter?.replace(/^session:/, '') ??
                        bot)
                      : ws.activeTab?.filter || bot)
                }
                key={agent.sessionId}
                onClick={() => {
                  setSelection(agent.sessionId)
                  selectTool(active, agent.sessionId)
                }}
                className={clsx(
                  chip,
                  'pl-1 aria-checked:bg-state-selected aria-checked:font-medium',
                )}
              >
                <AgentAvatar
                  agentId={agent.sessionId}
                  avatar={agent.avatar}
                  avatarBackground={agent.avatarBackground}
                  provider={agent.provider}
                  size={20}
                  showBadge={false}
                />
                {agent.title}
              </button>
            ))}
          </div>
        )}
    </>
  )
}
