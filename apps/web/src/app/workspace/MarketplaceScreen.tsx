import { ArrowLeft } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { TeamHomeView } from '../../views/cloud/team-home'
import { ConnectorInfoView } from '../../views/ConnectorInfoView'
import {
  connectorInfoActions,
  connectorInfoAttention,
  connectorInfoDisconnectAction,
} from '../scopeContent/connectorInfoActions'

import { useMainPageConnectorInfo } from './useMainPageConnectorInfo'

import type { WorkspaceController } from './useWorkspaceController'
import type { ConnectorDetailRef } from '../../lib/appRoutes'
import type { AtlasTeam, UserInfo } from '../../types'
import type { ConnectorInfoContext } from '../scopeContent/connectorInfoActions'

export function MarketplaceScreen({ ws, user }: { ws: WorkspaceController; user: UserInfo }) {
  const tab = ws.mainPageTab
  const team = ws.teams.find((item) => item.id === tab?.scope.teamId)

  if (!tab || !team) return null

  return <TeamMarketplace key={team.id} ws={ws} user={user} team={team} tab={tab} />
}

function TeamMarketplace({
  ws,
  user,
  team,
  tab,
}: {
  ws: WorkspaceController
  user: UserInfo
  team: AtlasTeam
  tab: NonNullable<WorkspaceController['mainPageTab']>
}) {
  const teamId = team.id
  const info = useMainPageConnectorInfo(ws, teamId)
  const detail = tab.connectorDetail?.provider === 'instabox' ? tab.connectorDetail : null
  const setDetail = (connectorDetail: ConnectorDetailRef | null) =>
    ws.updateTab(tab.id, (current) => ({ ...current, connectorDetail }))
  const { openSettingsSection, refreshConnectors, stableOpenAgentChatWithPrompt } = ws
  const infoContext: ConnectorInfoContext = {
    ...info,
    connectorDetail: detail,
    onAccountsChanged: refreshConnectors,
  }

  if (detail)
    return (
      <div className="flex h-full flex-col">
        <Button
          size="sm"
          variant="ghost"
          className="mx-5 my-2 self-start"
          onClick={() => setDetail(null)}
        >
          <ArrowLeft size={15} />
          {t('Back')}
        </Button>
        <ConnectorDetail
          ws={ws}
          user={user}
          info={infoContext}
          detail={detail}
          onDetailChange={setDetail}
          onOpenAgentChat={stableOpenAgentChatWithPrompt}
          onOpenSettingsSection={openSettingsSection}
        />
      </div>
    )

  const previous = ws.surfaceHistory[ws.surfaceHistoryIndex - 1]?.page
  const backToList =
    previous?.scope.teamId === teamId &&
    previous.active === 'team.integrations' &&
    !previous.marketplace?.item &&
    previous.marketplace?.section !== 'custom'
  const parentSection = backToList
    ? (previous.marketplace?.section ?? 'discover')
    : tab.marketplace?.section

  return (
    <TeamHomeView
      team={team}
      teamId={teamId}
      currentUserId={user.id}
      parentSection={parentSection}
      back={() => {
        if (backToList) {
          ws.workspaceActions.stepSurface(-1)

          return
        }
        ws.updateTab(
          tab.id,
          (current) => ({
            ...current,
            connectorDetail: null,
            marketplace: {
              section:
                tab.marketplace?.section === 'custom'
                  ? 'connectors'
                  : (tab.marketplace?.section ?? 'discover'),
            },
          }),
          { history: 'replace' },
        )
      }}
      page={
        tab.marketplace ?? {
          section: tab.addIntegrationOpen ? 'connectors' : 'discover',
          item: tab.connectorDetail?.provider,
        }
      }
      filter={tab.filter}
      refreshKey={tab.refreshKey}
      navigate={(page, filter = '', replace = false) =>
        ws.updateTab(
          tab.id,
          (current) => ({
            ...current,
            marketplace: page,
            filter,
            connectorDetail: null,
            addIntegrationOpen: false,
          }),
          { history: replace ? 'replace' : 'record' },
        )
      }
      onChat={stableOpenAgentChatWithPrompt}
      onOpenBot={(id) => ws.workspaceActions.selectSession(id, { teamId })}
      instaboxAccounts={info.accounts?.instabox ?? []}
      onOpenConnectorInfo={setDetail}
      onChanged={refreshConnectors}
    />
  )
}

function ConnectorDetail({
  ws,
  user,
  info,
  detail,
  onDetailChange,
  onOpenAgentChat,
  onOpenSettingsSection,
}: {
  ws: WorkspaceController
  user: UserInfo
  info: ConnectorInfoContext
  detail: ConnectorDetailRef
  onDetailChange: (detail: ConnectorDetailRef | null) => void
  onOpenAgentChat: (prompt: string, options?: { send?: boolean }) => void
  onOpenSettingsSection: (section: string) => void
}) {
  return (
    <ConnectorInfoView
      teamId={info.scope.teamId}
      currentUserId={user.id}
      provider={detail.provider}
      connectorId={detail.connectorId}
      refreshKey={ws.connectorsRefreshKey}
      inAppActionsForConnection={(id) => connectorInfoActions(info, id)}
      disconnectActionForConnection={(id) => connectorInfoDisconnectAction(info, id)}
      onpremCluster={(id) => info.accounts?.onprem.find((cluster) => cluster.id === id)}
      attentionForConnection={(id) => connectorInfoAttention(info, id)}
      onExit={() => onDetailChange(null)}
      onConnectionsChanged={ws.refreshConnectors}
      onOpenAgentChat={onOpenAgentChat}
      onOpenSettingsSection={onOpenSettingsSection}
      onNameResolved={(name) =>
        name === detail.name ? undefined : onDetailChange({ ...detail, name })
      }
    />
  )
}
