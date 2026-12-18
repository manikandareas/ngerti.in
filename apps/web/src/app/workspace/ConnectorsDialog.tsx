import { ArrowLeft } from 'lucide-react'
import { useCallback, useState } from 'react'

import { Modal } from '../../components/Modal'
import { t } from '../../i18n'
import { TeamHomeView } from '../../views/cloud/team-home'
import { ConnectorInfoView } from '../../views/ConnectorInfoView'
import {
  connectorInfoActions,
  connectorInfoAttention,
  connectorInfoDisconnectAction,
} from '../scopeContent/connectorInfoActions'

import { connectorsDialogFor } from './store/connectorsDialog'
import { useMainPageConnectorInfo } from './useMainPageConnectorInfo'

import type { ConnectorsDialogState } from './store/connectorsDialog'
import type { WorkspaceController } from './useWorkspaceController'
import type { ConnectorDetailRef } from '../../lib/appRoutes'
import type { UserInfo } from '../../types'
import type { ConnectorInfoContext } from '../scopeContent/connectorInfoActions'

/**
 * Connectors, as a dialog over whatever the pane shows: the list, or one
 * connector's detail after Manage, with a back arrow to the list. Escape, the
 * close button or a click outside close it and leave the page where it was.
 */
export function ConnectorsDialog({ ws, user }: { ws: WorkspaceController; user: UserInfo }) {
  const teamId = ws.scope?.teamId

  return teamId ? (
    <TeamConnectorsDialog key={`${user.id}:${teamId}`} ws={ws} user={user} teamId={teamId} />
  ) : null
}

function TeamConnectorsDialog({
  ws,
  user,
  teamId,
}: {
  ws: WorkspaceController
  user: UserInfo
  teamId: string
}) {
  const { connectorsDialog, workspaceActions, workspaceStore } = ws
  const open = connectorsDialog !== null
  // The last open state keeps the panel's content on screen while it closes.
  const [shown, setShown] = useState<ConnectorsDialogState>(
    () => connectorsDialog ?? connectorsDialogFor(),
  )

  if (connectorsDialog && connectorsDialog !== shown) setShown(connectorsDialog)

  const close = useCallback(() => workspaceActions.setConnectorsDialog(null), [workspaceActions])
  const updateDialog = useCallback(
    (patch: Partial<ConnectorsDialogState>) => {
      const current = workspaceStore.getState().connectorsDialog

      if (current) workspaceActions.setConnectorsDialog({ ...current, ...patch })
    },
    [workspaceActions, workspaceStore],
  )
  const setDetail = useCallback(
    (detail: ConnectorDetailRef | null) => updateDialog({ detail }),
    [updateDialog],
  )
  const info = useMainPageConnectorInfo(ws, teamId, close)
  const { openSettingsSection, stableOpenAgentChatWithPrompt, refreshConnectors } = ws
  // Settings and a new chat both open behind the dialog; close it to show them.
  const onOpenSettingsSection = (section: string) => {
    close()
    openSettingsSection(section)
  }
  const onOpenAgentChat = (prompt: string, options?: { send?: boolean }) => {
    close()
    stableOpenAgentChatWithPrompt(prompt, options)
  }
  const detail = shown.detail?.provider === 'instabox' ? shown.detail : null
  const team = ws.teams.find((item) => item.id === teamId)
  const initialApp = shown.app ?? shown.detail?.provider

  if (!team) return null
  const infoContext: ConnectorInfoContext = {
    ...info,
    connectorDetail: detail,
    onAccountsChanged: refreshConnectors,
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title={detail?.name ?? t('Marketplace')}
      // The body's own heading names it on screen; the title stays for screen readers.
      titleHidden
      width={920}
      fillHeight
      focusFirstControl={false}
      headerInset="wide"
      headerDivider={false}
      headerLeading={
        detail ? (
          <button
            type="button"
            aria-label={t('Back')}
            onClick={() => setDetail(null)}
            className="-ml-1.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md text-tertiary transition-colors hover:bg-state-hover hover:text-main"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        ) : undefined
      }
    >
      {detail ? (
        <ConnectorDetail
          ws={ws}
          user={user}
          info={infoContext}
          detail={detail}
          onDetailChange={setDetail}
          onOpenAgentChat={onOpenAgentChat}
          onOpenSettingsSection={onOpenSettingsSection}
        />
      ) : (
        <TeamHomeView
          key={`${team.id}:${initialApp ?? ''}:${open}`}
          team={team}
          teamId={teamId}
          initialApp={initialApp}
          instaboxAccounts={info.accounts?.instabox ?? []}
          githubInstallations={info.githubInstallations}
          linearWorkspaces={info.accounts?.linear ?? []}
          onOpenSettingsSection={onOpenSettingsSection}
          onOpenConnectorInfo={setDetail}
          onChanged={refreshConnectors}
        />
      )}
    </Modal>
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
