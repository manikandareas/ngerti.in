import { Store } from 'lucide-react'
import clsx from 'clsx'
import { memo } from 'react'

import { getsCodeUpdates, watchStamp } from '../../app/workspace/code/codeNotices'
import { ModeSlide } from '../../app/workspace/ModeSlide'
import { t } from '../../i18n'
import { SidebarNavItem, SidebarNavIcon, SIDEBAR_PANEL_PADDING_CLASS } from '../SidebarNavItem'
import { Button } from '../ui/button'

import { CodeSidebar } from './CodeSidebar'
import { SidebarHeaderBar } from './header'
import { ModeTitle } from './ModeTitle'
import { SidebarBackControl, SidebarNavStack } from './nav-stack'
import { SidebarIdentitySelector } from './parts'
import { SidebarSectionList } from './sections-list'
import { SidebarDialogs } from './SidebarDialogs'
import { SidebarFooter } from './SidebarFooter'
import { WORKSPACE_SIDEBAR_WIDTH } from './state'
import { useSidebarNavigation } from './useSidebarModes'

export const Sidebar = memo(function Sidebar(props: Parameters<typeof useSidebarNavigation>[0]) {
  const navigation = useSidebarNavigation(props)
  const {
    scope,
    agentSessionId,
    user,
    onLogout,
    teamSegment,
    identitySegment,
    canGoBack,
    canGoForward,
    history,
    onBack,
    onForward,
    onSidebarBack,
    hierarchy,
    onOpenComputers,
    onOpenSettings,
    onOpenMyPreferences,
    onOpenUserSettings,
    onOpenShortcutsHelp,
    onSearch,
    onCreateTeam,
    pendingInvitations,
    onAcceptInvitation,
    onRejectInvitation,
    collapsed,
    onToggleCollapse,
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
    openMode,
    sidebarSections,
    createTask,
    flatSections,
    selectFlat,
    searchCode,
    listProps,
    showSidebar,
    closeDrawer,
  } = navigation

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
          'sidebar-surface absolute left-0 top-0 bottom-0 z-40 flex flex-col overflow-hidden',
          'transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]',
          showSidebar ? 'pointer-events-auto' : 'pointer-events-none',
          // Lift the panel off the content while it floats; docked it sits flush.
          collapsed && peek && 'is-floating shadow-2xl rounded-r-xl',
        )}
      >
        <>
          <SidebarHeaderBar
            collapsed={collapsed}
            onToggleCollapse={onToggleCollapse}
            canGoBack={canGoBack}
            canGoForward={canGoForward}
            onBack={onBack}
            onForward={onForward}
            history={history}
            chatOf={(id) => agentSessions.find((chat) => chat.sessionId === id)}
            onSearch={mode === 'code' ? undefined : onSearch}
          />
          {teamView && (
            <ModeTitle
              mode={mode}
              attention={
                codeItems.some((item) => item.dot === 'waiting') ||
                agentSessions.some((task) => getsCodeUpdates(task) && Boolean(watchStamp(task)))
              }
              change={openMode}
              create={createTask}
            />
          )}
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
                <nav
                  onScroll={chrome.handleNavScroll}
                  className="workspace-flat-sidebar min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-2 pb-2 scrollbar-thin scrollbar-overlay"
                >
                  <SidebarSectionList {...listProps} compactRows sections={flatSections} />
                </nav>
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
        </>
        <div className="titlebar-no-drag shrink-0 px-2.5 pt-1">
          <SidebarNavItem
            icon={<SidebarNavIcon icon={Store} />}
            label={t('Marketplace')}
            active={navigation.active === 'team.integrations' || navigation.active === 'team.accounts'}
            onClick={() => selectFlat('team.integrations')}
          />
        </div>
        <SidebarFooter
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
