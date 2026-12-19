import { clsx } from 'clsx'
import { Maximize2, Minimize2, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { PixelIcon } from '../../components/secondary-sidebar/PixelIcon'
import { iconButton, chip } from '../../components/secondary-sidebar/rows'
import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'
import { emptyNavigation } from '../../lib/appRoutes'
import { desktopTabSession } from '../../lib/sessionDesktops'
import { createWorkspaceTabFromNavigation } from '../workspaceTabFactory'

import { useConversationSidebar } from './ConversationSidebarContext'

import type { SidebarDetails } from './ConversationSidebarContext'
import type { WorkspaceController } from './useWorkspaceController'

const TOOLS = ['Files', 'Computer', 'Browser', 'Terminal'] as const

type Tool = (typeof TOOLS)[number]

function category(active?: string): Tool | 'Resources' {
  if (active === 'team.files' || active === 'team.artifact') return 'Files'
  if (active === 'team.desktop') return 'Computer'
  if (active === 'team.browser') return 'Browser'
  if (active === 'team.terminal') return 'Terminal'

  return 'Resources'
}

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
  const teamId = ws.scope?.teamId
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

  function selectTool(tool: Tool, sessionId = target) {
    if (!teamId || (tool !== 'Browser' && !sessionId)) return
    const existing = ws.tabs.find((tab) => {
      if (category(tab.active) !== tool) return false
      if (tool === 'Browser') return true
      if (!sessionId) return false
      if (tool === 'Files')
        return (
          tab.active === 'team.files' &&
          (tab.fileSource?.sessionId ?? ws.selectedSessionId ?? '') === sessionId
        )
      if (tool === 'Terminal') return (tab.filter || ws.selectedSessionId || '') === sessionId

      return desktopTabSession(tab.id) === sessionId || tab.filter === `session:${sessionId}`
    })

    details.closeDetails()
    if (existing) {
      workspaceActions.activateTab(existing.id, { openDock: true })

      return
    }
    const scope = { kind: 'team' as const, teamId }
    const navigation =
      tool === 'Files' && sessionId
        ? emptyNavigation(scope, 'team.files', { filter: '/workspace/', fileSource: { sessionId } })
        : tool === 'Terminal'
          ? emptyNavigation(scope, 'team.terminal', { filter: sessionId })
          : tool === 'Computer'
            ? emptyNavigation(scope, 'team.desktop', { filter: `session:${sessionId}` })
            : emptyNavigation(scope, 'team.browser')

    workspaceActions.openTab(createWorkspaceTabFromNavigation(navigation), {
      openDock: true,
      replaceLoneFreshTab: true,
    })
  }

  const botPanel = details.kind === 'Agent'
  const tabs = botPanel
    ? (['Agent', 'Files', 'Computer'] as const)
    : [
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
            ? 'bot-nav flex shrink-0 items-center gap-1 px-3 py-2'
            : 'flex h-[42px] shrink-0 items-stretch gap-1 border-b border-line-control px-3'
        }
      >
        <div
          role="tablist"
          aria-label={t('Sidebar')}
          className={
            botPanel
              ? 'flex min-w-0 flex-1 gap-1'
              : 'flex min-w-0 flex-1 gap-3 overflow-x-auto [scrollbar-width:none]'
          }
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
              className={
                botPanel
                  ? 'bot-tab flex h-8 items-center justify-center gap-1.5 rounded-lg px-2 text-[13px] font-medium text-secondary hover:bg-state-hover aria-selected:bg-state-selected aria-selected:text-main'
                  : clsx(
                      '-mb-px shrink-0 border-b-2 border-transparent text-[13px] whitespace-nowrap transition-colors aria-selected:border-current disabled:opacity-40',
                      active === name
                        ? 'font-medium text-main'
                        : 'text-tertiary hover:text-secondary',
                    )
              }
            >
              {botPanel && (name === 'Agent' || name === 'Files' || name === 'Computer') && (
                <PixelIcon name={name} />
              )}
              {t(name)}
            </button>
          ))}
        </div>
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
              className={clsx('self-center', iconButton)}
            >
              {ws.workspaceDockExpanded ? (
                <Minimize2 className="size-3.5" />
              ) : (
                <Maximize2 className="size-3.5" />
              )}
            </button>
          </Tooltip>
        )}
        <button
          type="button"
          aria-label={t('Close sidebar')}
          onClick={(event) => {
            const surface = event.currentTarget.closest('.workspace-conversation-surface')

            sidebar?.toggle()
            surface?.querySelector<HTMLElement>('[data-summary-toggle]')?.focus()
          }}
          className={clsx('self-center', iconButton)}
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
