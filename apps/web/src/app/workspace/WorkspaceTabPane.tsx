import clsx from 'clsx'
import { Fragment, memo, useCallback, useMemo } from 'react'

import { KubeContextProvider } from '../../hooks/KubeContextProvider'
import { WorkspaceTabContext } from '../../hooks/useWorkspaceTab'
import { t } from '../../i18n'
import { connectKubernetesCluster } from '../../lib/kubernetesCluster'
import { WorkspaceRowLinkProvider } from '../../lib/WorkspaceRowLinkProvider'
import { DEFAULT_GITLAB_NAV } from '../../views/gitlabNav'
import { PageMetaContext } from '../pageMetaContext'
import { ScopeContent } from '../scopeContent/ScopeContent'
import { pageLocationForTab } from '../workspaceTabFactory'

import { PaneAgentPage } from './LazyPanes'
import { useTabClusterPickers } from './useTabClusterPickers'
import { useTabConnectorActions } from './useTabConnectorActions'
import { useTabDetailSetters } from './useTabDetailSetters'
import { useTabPageMeta } from './useTabPageMeta'
import { useTabViewSetters } from './useTabViewSetters'
import { paneLayout, useWatchedDockTab } from './watchedDockTabs'

import type { WorkspaceTabPaneProps } from './paneTypes'

function useTabBindings({
  tab,
  conversationId,
  active,
  accounts,
  user,
  copyLink,
  openInChat,
  updateTab,
  enterScopeInTab,
  enterCluster,
  onRequestBindGithub,
  onRequestBindGitlab,
  dockVisible = true,
}: WorkspaceTabPaneProps) {
  const tabId = tab.id
  const layout = paneLayout(active, dockVisible, useWatchedDockTab(tabId))
  const onBrowserNavigate = useCallback(
    (url: string) => {
      updateTab(
        tabId,
        (current) => (current.browserUrl === url ? current : { ...current, browserUrl: url }),
        { history: 'replace' },
      )
    },
    [tabId, updateTab],
  )
  // Bound here rather than at the call site: a closure built per tab in the
  // workspace's render is a new identity every time, and the memo would never
  // hold.
  const paneTeamId = tab.scope.kind === 'team' ? tab.scope.teamId : null
  const onConnectGithub = useCallback(() => {
    if (paneTeamId) onRequestBindGithub({ teamId: paneTeamId, tabId })
  }, [paneTeamId, tabId, onRequestBindGithub])
  const onConnectGitlab = useCallback(() => {
    if (paneTeamId) onRequestBindGitlab({ teamId: paneTeamId, tabId })
  }, [paneTeamId, tabId, onRequestBindGitlab])
  const namespace = tab.scope.kind === 'cluster' ? (tab.scope.namespace ?? '') : ''

  // RBAC mask re-check: re-fetch the cluster's kubeconfig and point the tab at
  // the returned context before re-probing. For VKE this issues a FRESH
  // credential — VKE materializes in-cluster RBAC bindings at kubeconfig issue
  // time, so a grant made after connecting never applies to the already-loaded
  // credential and a plain probe retry would 403 forever.
  const refreshClusterKubeconfig = useCallback(async () => {
    const scope = tab.scope

    if (scope.kind !== 'cluster') return
    const r = await connectKubernetesCluster(scope, { fresh: true })

    updateTab(tabId, (cur) => ({
      ...cur,
      kubeconfigContext: r.context,
      kubeconfigContextError: null,
    }))
  }, [tab.scope, tabId, updateTab])

  const detailSetters = useTabDetailSetters(tabId, updateTab)
  const pageHref = pageLocationForTab(tab).href
  const viewSetters = useTabViewSetters(tabId, updateTab)
  const connectorActions = useTabConnectorActions({ tabId, tab, enterScopeInTab })
  const clusterPickers = useTabClusterPickers({
    tabId,
    tab,
    accounts,
    enterScopeInTab,
    enterCluster,
  })
  const { setPageMeta, pageMetaContext, rowLinkValue, workspaceTabContextValue } = useTabPageMeta({
    tabId,
    userId: user.id,
    tab,
    active: active && dockVisible,
    pageHref,
    updateTab,
    copyLink,
    openInChat,
  })

  const tabContext = useMemo(
    () => ({ ...workspaceTabContextValue, conversationId, fileSource: tab.fileSource }),
    [workspaceTabContextValue, conversationId, tab.fileSource],
  )

  return {
    layout,
    tabContext,
    pageMetaContext,
    rowLinkValue,
    pageHref,
    setPageMeta,
    scopeActions: {
      ...detailSetters,
      ...viewSetters,
      ...connectorActions,
      ...clusterPickers,
      onBrowserNavigate,
      onConnectGithub,
      onConnectGitlab,
      namespace,
      refreshClusterKubeconfig,
    },
  }
}

// Memoized: the workspace re-renders several times per tab switch, and without
// this every one of those re-rendered every mounted tab's whole page tree — the
// panes the user cannot see were measured costing 233-273ms of the ~350ms wait.
export const WorkspaceTabPane = memo((props: WorkspaceTabPaneProps) => {
  const { tab, active, user, mounted, renderAgentPage = true } = props
  const { layout, tabContext, pageMetaContext, rowLinkValue, pageHref, setPageMeta, scopeActions } =
    useTabBindings(props)

  return (
    <WorkspaceRowLinkProvider value={rowLinkValue}>
      <WorkspaceTabContext.Provider value={tabContext}>
        <div className={layout.className} style={layout.style}>
          {mounted && (
            <div className="flex-1 min-h-0 flex">
              <div
                className={clsx(
                  'flex-1 min-w-0 min-h-0 scrollbar-thin',
                  tab.active === 'team.desktop'
                    ? 'overflow-x-hidden overflow-y-auto'
                    : 'overflow-auto',
                  tab.active === 'team.agent' && 'hidden',
                )}
              >
                <div className="h-full min-w-0 flex flex-col">
                  <PageMetaContext.Provider value={pageMetaContext}>
                    <KubeContextProvider context={tab.kubeconfigContext}>
                      {tab.active === 'team.new-tab' ? null : (
                        <ScopeContent
                          {...scopeActions}
                          scope={tab.scope}
                          active={tab.active}
                          databaseConnections={props.databaseConnections}
                          currentUserId={user.id}
                          filter={tab.filter}
                          browserUrl={tab.browserUrl}
                          onFilterChange={props.onFilterChange}
                          refreshKey={tab.refreshKey}
                          kubeconfigContext={tab.kubeconfigContext}
                          kubeconfigContextError={tab.kubeconfigContextError}
                          accounts={props.accounts}
                          githubInstallations={props.githubInstallations}
                          gitlabBindings={props.gitlabBindings}
                          grafanaInstances={props.grafanaInstances}
                          target={tab.target}
                          s3Detail={tab.s3Detail}
                          architectureDetail={tab.architectureDetail ?? null}
                          designDetail={tab.designDetail ?? null}
                          ngertiinDashboard={tab.ngertiinDashboard ?? null}
                          ngertiinDashboards={tab.ngertiinDashboards}
                          linearNav={tab.linearNav ?? null}
                          restoredTitle={tab.restoredTitle}
                          awsDetail={tab.awsDetail ?? null}
                          cloudflareDetail={tab.cloudflareDetail ?? null}
                          grafanaInstance={tab.grafanaInstance}
                          dashboardTarget={tab.dashboardTarget}
                          traceDatasourceTarget={tab.traceDatasourceTarget}
                          logDatasourceTarget={tab.logDatasourceTarget}
                          sshTerminal={tab.sshTerminal}
                          githubNav={tab.githubNav}
                          gitlabNav={tab.gitlabNav ?? DEFAULT_GITLAB_NAV}
                          repoProvider={tab.repoProvider}
                          onOpenSettingsSection={props.onOpenSettingsSection}
                          enterCluster={props.enterCluster}
                          onOpenLightsailSsh={props.openLightsailSshTab}
                          onOpenEc2Ssh={props.openEc2SshTab}
                          onOpenGceSsh={props.openGceSshTab}
                          openInChat={props.openInChat}
                          onOpenAgentChat={props.onOpenAgentChat}
                          onOpenPlanInChat={props.onOpenPlanInChat}
                          onOpenConversation={props.onOpenConversation}
                          isTeamAdmin={props.isTeamAdmin}
                          onOpenAuditConversation={props.onOpenAuditConversation}
                          onOpenNodeLink={props.onOpenNodeLink}
                          onOpenNgertiinLink={props.onOpenNgertiinLink}
                        />
                      )}
                    </KubeContextProvider>
                  </PageMetaContext.Provider>
                </div>
              </div>
              {renderAgentPage && (
                <PaneAgentPage
                  tab={tab}
                  user={user}
                  active={active}
                  isTeamAdmin={props.isTeamAdmin}
                  pageHref={pageHref}
                  agentUnbound={props.firstRunDevForced}
                  pendingPageImport={props.pendingPageImport}
                  pendingChatPrompt={props.pendingChatPrompt}
                  onDockAgentToSidebar={props.onDockAgentToSidebar}
                  updateTab={props.updateTab}
                  onAgentSessionTitle={props.onAgentSessionTitle}
                  onOpenNgertiinLink={props.onOpenNgertiinLink}
                  onOpenSettingsSection={props.onOpenSettingsSection}
                  onPagePendingImportConsumed={props.onPagePendingImportConsumed}
                  onChatPromptConsumed={props.onChatPromptConsumed}
                  setPageMeta={setPageMeta}
                />
              )}
            </div>
          )}
          {tab.switching && <ClusterTransition tab={tab} />}
        </div>
      </WorkspaceTabContext.Provider>
    </WorkspaceRowLinkProvider>
  )
})

function ClusterTransition({ tab }: Pick<WorkspaceTabPaneProps, 'tab'>) {
  return (
    <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-main text-tertiary text-[12.5px]">
      <div className="w-6 h-6 rounded-full border-2 border-line-control border-t-action-primary animate-spin" />
      <div>
        {t('Connecting to {cluster}…')
          .split('{cluster}')
          .map((part, i, parts) => (
            <Fragment key={i}>
              {part}
              {i < parts.length - 1 && <span className="text-secondary">{tab.clusterLabel}</span>}
            </Fragment>
          ))}
      </div>
    </div>
  )
}
