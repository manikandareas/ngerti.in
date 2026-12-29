import clsx from 'clsx'
import { memo } from 'react'

import { getsCodeUpdates, watchStamp } from '../../app/workspace/code/codeNotices'
import { ModeSlide } from '../../app/workspace/ModeSlide'
import { t } from '../../i18n'
import { workspaceDesktopBridge } from '../../workspace-oauth'
import { SidebarSearchButton } from '../session-search/SidebarSearchButton'
import { SIDEBAR_PANEL_PADDING_CLASS } from '../SidebarNavItem'
import { Button } from '../ui/button'

import { CodeSidebar } from './CodeSidebar'
import { SidebarHeaderBar } from './header'
import { ModeTitle } from './ModeTitle'
import { SidebarBackControl, SidebarNavStack, SidebarToggleButton } from './nav-stack'
import { SidebarIdentitySelector } from './parts'
import { chatSectionActions } from './section-actions'
import { SidebarSectionList } from './sections-list'
import { SidebarChats } from './SidebarChats'
import { SidebarDialogs } from './SidebarDialogs'
import { SidebarFooter } from './SidebarFooter'
import { WORKSPACE_SIDEBAR_WIDTH } from './state'
import { useSidebarNavigation } from './useSidebarModes'
import { SidebarMarketplace, WorkspaceShortcuts } from './WorkspaceShortcuts'

import type { MouseEvent } from 'react'

export const Sidebar = memo(function Sidebar(props: Parameters<typeof useSidebarNavigation>[0]) {
  const navigation = useSidebarNavigation(props)
  const {
    scope,
    agentSessionId,
    user,
    onLogout,
    teamSegment,
    identitySegment,
    onSidebarBack,
    hierarchy,
    onOpenComputers,
    onOpenSettings,
    onOpenMyPreferences,
    onOpenUserSettings,
    onOpenShortcutsHelp,
    onSearch,
    onOpenKey,
    onCreateTeam,
    pendingInvitations,
    onAcceptInvitation,
    onRejectInvitation,
    collapsed,
    dynamicNavigation,
    chatNavKeysLive,
    teamId,
    chrome,
    peek,
    setPeek,
    agentSessions,
    view,
    teamView,
    settingsBack,
    setItemMenu,
    paneId,
    mode,
    codeItems,
    openChats,
    sidebarSections,
    createTask,
    flatSections,
    selectFlat,
    searchCode,
    listProps,
    showSidebar,
    closeDrawer,
  } = navigation
  const flow = teamView && mode === 'flow'
  const active = navigation.active
  const shortcut = flow && navigation.chatShown ? 'team.chats' : active

  function selectShortcut(key: string, event: MouseEvent<HTMLButtonElement>) {
    if (onOpenKey && (event.metaKey || event.ctrlKey)) onOpenKey(key, null, true)
    else if (key === 'team.chats') openChats()
    else selectFlat(key)
  }

  return (
    <>
      <div
        aria-hidden
        className="workspace-sidebar-spacer flex-shrink-0 t-resize"
        style={{ width: collapsed ? 0 : WORKSPACE_SIDEBAR_WIDTH }}
      />
      {collapsed && (
        <div
          className="absolute left-0 top-0 bottom-0 z-30 w-2.5"
          onPointerMove={(event) => {
            if (event.pointerType === 'mouse' && !event.buttons) setPeek(true)
          }}
        />
      )}
      {!collapsed && (
        <Button
          variant="plain"
          type="button"
          className="workspace-sidebar-backdrop hidden fixed inset-0 z-30 bg-black/40"
          aria-label={t('Hide sidebar')}
          onClick={closeDrawer}
        />
      )}
      <aside
        inert={!showSidebar}
        onScroll={flow ? chrome.handleNavScroll : undefined}
        style={{
          width: WORKSPACE_SIDEBAR_WIDTH,
          transform: showSidebar ? 'translateX(0)' : 'translateX(-100%)',
        }}
        data-sidebar-collapsed={collapsed ? 'true' : 'false'}
        data-focus-region={showSidebar ? 'sidebar' : undefined}
        // Closing under a stationary pointer also fires a leave event.
        // Only a fresh movement at the window edge can reopen the sidebar.
        onMouseLeave={(event) => {
          if (collapsed && event.clientX >= WORKSPACE_SIDEBAR_WIDTH) setPeek(false)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing)
            return
          if (collapsed && peek) {
            event.preventDefault()
            setPeek(false)
            document
              .querySelector<HTMLElement>(
                '[data-workspace-corner]:not([inert] *, [hidden] *) button[aria-pressed]',
              )
              ?.focus()
          } else closeDrawer()
        }}
        className={clsx(
          'sidebar-surface absolute left-0 top-0 bottom-0 z-40 flex flex-col',
          flow
            ? 'overflow-x-hidden overflow-y-auto overscroll-contain scrollbar-thin [overflow-anchor:none] [&>.workspace-mode]:flex-auto [&>.workspace-mode]:shrink-0'
            : 'overflow-hidden',
          'transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
          showSidebar ? 'pointer-events-auto' : 'pointer-events-none',
          // Lift the panel off the content while it floats; docked it sits flush.
          collapsed && peek && 'is-floating shadow-2xl rounded-r-xl',
        )}
      >
        <WorkspaceHeader navigation={navigation} />
        {teamView ? (
          <ModeSlide mode={mode}>
            {mode === 'code' ? (
              <CodeSidebar
                key={teamId + paneId}
                teamId={teamId}
                paneId={paneId}
                items={codeItems}
                sessions={agentSessions}
                select={selectFlat}
                menu={setItemMenu}
                create={createTask}
                search={onSearch ? searchCode : undefined}
                live={chatNavKeysLive}
                sessionId={agentSessionId}
              />
            ) : (
              <SidebarChats {...listProps} sections={flatSections} />
            )}
          </ModeSlide>
        ) : (
          <nav
            onScroll={chrome.handleNavScroll}
            className={clsx(
              SIDEBAR_PANEL_PADDING_CLASS,
              'flex-1 overflow-x-hidden overflow-y-auto scrollbar-thin scrollbar-overlay',
              'border-t border-transparent transition-colors duration-200 data-[scrolled]:border-line-control/60',
            )}
          >
            <SidebarNavStack viewKey={view.key} level={view.level}>
              {dynamicNavigation && !settingsBack && onSidebarBack && (
                <SidebarBackControl hierarchy={hierarchy} onBack={() => onSidebarBack()} />
              )}
              <SidebarSectionList {...listProps} sections={sidebarSections} />
            </SidebarNavStack>
          </nav>
        )}
        {dynamicNavigation &&
          identitySegment &&
          (scope.kind === 'aws-account' || scope.kind === 'gcp-project') && (
            <div className="px-3.5 pt-2.5 pb-3.5 titlebar-no-drag border-t border-line-control/60">
              <SidebarIdentitySelector scope={scope} segment={identitySegment} />
            </div>
          )}
        {teamView && (
          <WorkspaceShortcuts
            active={shortcut}
            inboxCount={navigation.inboxCount}
            onSelect={selectShortcut}
          />
        )}
        <SidebarFooter
          marketplace={<SidebarMarketplace active={active} onSelect={selectShortcut} />}
          {...{
            teamSegment,
            onOpenComputers,
            onOpenSettings,
            onOpenMyPreferences,
            onCreateTeam,
            user,
            onOpenUserSettings,
            onLogout,
            pendingInvitations,
            onAcceptInvitation,
            onRejectInvitation,
            onOpenShortcutsHelp,
          }}
        />
      </aside>
      <SidebarDialogs navigation={navigation} />
    </>
  )
})

function WorkspaceHeader({ navigation }: { navigation: ReturnType<typeof useSidebarNavigation> }) {
  const {
    teamView,
    collapsed,
    onToggleCollapse,
    canGoBack,
    canGoForward,
    onBack,
    onForward,
    history,
    agentSessions,
    onSearch,
    mode,
    codeItems,
    openMode,
    teamId,
    selectFlat,
    createTask,
  } = navigation
  // Keep the draggable window strip, traffic light clearance and history on desktop.
  const titlebar = !teamView || Boolean(workspaceDesktopBridge())

  return (
    <>
      {titlebar && (
        <SidebarHeaderBar
          collapsed={collapsed}
          onToggleCollapse={onToggleCollapse}
          canGoBack={canGoBack}
          canGoForward={canGoForward}
          onBack={onBack}
          onForward={onForward}
          history={history}
          chatOf={(id) => agentSessions.find((chat) => chat.sessionId === id)}
          onSearch={teamView ? undefined : onSearch}
        />
      )}
      {teamView && (
        <div className={clsx('shrink-0 pb-3', !titlebar && 'pt-4')}>
          <ModeTitle
            mode={mode}
            toggle={
              !titlebar &&
              onToggleCollapse && (
                <SidebarToggleButton
                  collapsed={collapsed}
                  onClick={onToggleCollapse}
                  className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                />
              )
            }
            attention={
              codeItems.some((item) => item.dot === 'waiting') ||
              agentSessions.some((task) => getsCodeUpdates(task) && Boolean(watchStamp(task)))
            }
            change={openMode}
            newMenu={
              <>
                {onSearch && <SidebarSearchButton round onSearch={onSearch} />}
                {chatSectionActions(teamId, selectFlat, createTask).Channels}
              </>
            }
          />
        </div>
      )}
    </>
  )
}
