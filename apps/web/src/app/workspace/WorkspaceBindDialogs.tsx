import { useEffect, useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { BindGithubDialog } from '../../views/BindGithubDialog'
import { BindGitlabDialog } from '../../views/BindGitlabDialog'
import { openMarketplace } from '../../views/cloud/marketplace'
import { ConnectAgentDialog } from '../../views/settings/ConnectAgentDialog'
import {
  PERSONAL_CREDENTIALS_CHANGED,
  announcePersonalCredential,
} from '../../views/settings/personalCredentials'
import { onWorkspaceTeamOAuth } from '../../workspace-team-oauth'

import type { WorkspaceController } from './useWorkspaceController'
import type { ConnectAgentLink } from '../../lib/connectAgentLink'

export function WorkspaceBindDialogs({ ws }: { ws: WorkspaceController }) {
  const {
    bindGithubTarget,
    setBindGithubTarget,
    bindGitlabTarget,
    setBindGitlabTarget,
    updateTab,
    teams,
    currentTeam,
    switchTeam,
    openSettingsSection,
    onSidebarSelect,
    refreshConnectors,
  } = ws
  const [connectAgent, setConnectAgent] = useState<ConnectAgentLink | null>(null)

  useEffect(() => api.onConnectAgentDeepLink(setConnectAgent), [])
  useEffect(() => {
    const onReturn = (event: Event) => {
      const { provider, teamId } =
        (event as CustomEvent<{ provider?: string; teamId?: string }>).detail ?? {}

      if (provider) openMarketplace(provider, teamId)
      refreshConnectors()
    }

    window.addEventListener(PERSONAL_CREDENTIALS_CHANGED, onReturn)

    return () => window.removeEventListener(PERSONAL_CREDENTIALS_CHANGED, onReturn)
  }, [refreshConnectors])
  useEffect(() => api.onPersonalCredentialDeepLink(announcePersonalCredential), [])
  useEffect(
    () =>
      onWorkspaceTeamOAuth(({ name, error, provider, bindingId, teamId }) => {
        if (error) {
          toast.apiError(t('Could not connect {name}', { name }), error)
        } else {
          refreshConnectors()
          toast.success(t('Connected {name}', { name }))
          if (bindingId && currentTeam?.id === teamId) openMarketplace(provider, teamId)
        }
      }),
    [refreshConnectors, currentTeam?.id],
  )
  useEffect(
    () =>
      api.onConnectorStaleDeepLink(({ name }) =>
        toast.error(
          t('Could not connect {name}', { name }),
          t('This connection attempt expired or was cancelled. Click Connect again.'),
          {
            action: {
              label: t('Connect'),
              onClick: () => onSidebarSelect('team.integrations'),
            },
          },
        ),
      ),
    [onSidebarSelect],
  )

  return (
    <>
      {connectAgent && (
        <ConnectAgentDialog
          key={`${connectAgent.url}:${connectAgent.code}`}
          link={connectAgent}
          teams={teams}
          currentTeamId={currentTeam?.id}
          onClose={() => setConnectAgent(null)}
          onConnected={(teamId) => {
            setConnectAgent(null)
            switchTeam(teamId)
            openSettingsSection('workspace.agent')
          }}
        />
      )}
      {bindGithubTarget && (
        <BindGithubDialog
          open
          teamId={bindGithubTarget.teamId}
          onClose={() => setBindGithubTarget(null)}
          onBound={() => {
            const target = bindGithubTarget

            setBindGithubTarget(null)
            updateTab(target.tabId, (tab) => ({
              ...tab,
              refreshKey: tab.refreshKey + 1,
            }))
          }}
        />
      )}
      {bindGitlabTarget && (
        <BindGitlabDialog
          open
          teamId={bindGitlabTarget.teamId}
          onClose={() => setBindGitlabTarget(null)}
          onBound={() => {
            const target = bindGitlabTarget

            setBindGitlabTarget(null)
            updateTab(target.tabId, (tab) => ({
              ...tab,
              refreshKey: tab.refreshKey + 1,
            }))
          }}
        />
      )}
    </>
  )
}
