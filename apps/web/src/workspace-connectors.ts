import { request, withQuery } from './workspace-request.ts'
import { cancelWorkspaceTeamOAuth, startWorkspaceTeamOAuth } from './workspace-team-oauth.ts'

import type { TeamConnectorsBundle } from './types/app-misc'
import type { LarkAvailableChat, LarkChatMapping, LarkUserMapping } from './types/messaging'
import type { PersonalCredential } from './types/personal-credentials'
import type {
  AsanaAccount,
  GitlabBinding,
  GitlabBindingNamespaces,
  GitlabMergeRequest,
  GitlabPipeline,
  GitlabProject,
  JiraSite,
  LinearWorkspace,
  SentryAccount,
} from './types/onprem-git'
import type { PlaudAccount } from './types/plaud'
import type { NotionIntegration, ResendIntegration, SonarqubeIntegration, TrelloIntegration } from './types/provider-accounts'

const teamPath = (teamId: string) => `/teams/${encodeURIComponent(teamId)}`
const sonarqubePath = (teamId: string) => `${teamPath(teamId)}/sonarqube-integrations`
const notionPath = (teamId: string) => `${teamPath(teamId)}/notion-integrations`
const larkPath = (teamId: string) => `${teamPath(teamId)}/lark-installations`
const gitlabPath = (teamId: string, bindingId?: string) =>
  `${teamPath(teamId)}/gitlab-bindings${bindingId ? `/${encodeURIComponent(bindingId)}` : ''}`
const linearPath = (teamId: string, bindingId: string) =>
  `${teamPath(teamId)}/linear-workspaces/${encodeURIComponent(bindingId)}`

function connectorAccessPath(teamId: string, collection: string, bindingId: string) {
  const leaf = collection === 'onprem-clusters' ? 'member-access' : 'access'
  return `${teamPath(teamId)}/${encodeURIComponent(collection)}/${encodeURIComponent(bindingId)}/${leaf}`
}

function normalizeAccountIds<T extends { id: string }>(
  items: Array<T & { accountId?: string }>,
): T[] {
  return Array.isArray(items)
    ? items.map((item) => ({ ...item, id: item.accountId ?? item.id }))
    : []
}

export const workspaceConnectors = {
  atlasListLinearWorkspaces: async (teamId) =>
    (await request<{ workspaces: LinearWorkspace[] }>(`${teamPath(teamId)}/linear-workspaces`))
      .workspaces,
  atlasStartLinearOAuth: (teamId) => startWorkspaceTeamOAuth('linear', teamId),
  atlasCancelLinearOAuth: (teamId) => cancelWorkspaceTeamOAuth('linear', teamId),
  atlasUnbindLinear: (teamId, bindingId) =>
    request(`${teamPath(teamId)}/linear-workspaces/${encodeURIComponent(bindingId)}`, 'DELETE'),
  atlasGetLinearIssue: (teamId, bindingId, identifier) =>
    request(`${linearPath(teamId, bindingId)}/issues/${encodeURIComponent(identifier)}`),
  atlasListLinearTeams: (teamId, bindingId) => request(`${linearPath(teamId, bindingId)}/teams`),
  atlasListLinearTeamIssues: (teamId, bindingId, linearTeamId, cursor) =>
    request(withQuery(`${linearPath(teamId, bindingId)}/teams/${encodeURIComponent(linearTeamId)}/issues`, { cursor: cursor || undefined })),
  atlasListAsanaAccounts: async (teamId) =>
    (await request<{ accounts: AsanaAccount[] }>(`${teamPath(teamId)}/asana-accounts`)).accounts,
  atlasStartAsanaOAuth: (teamId) => startWorkspaceTeamOAuth('asana', teamId),
  atlasCancelAsanaOAuth: (teamId) => cancelWorkspaceTeamOAuth('asana', teamId),
  atlasUnbindAsana: (teamId, bindingId) =>
    request(`${teamPath(teamId)}/asana-accounts/${encodeURIComponent(bindingId)}`, 'DELETE'),
  atlasListJiraSites: async (teamId) =>
    (await request<{ sites: JiraSite[] }>(`${teamPath(teamId)}/jira-sites`)).sites,
  atlasStartJiraOAuth: (teamId) => startWorkspaceTeamOAuth('jira', teamId),
  atlasCancelJiraOAuth: (teamId) => cancelWorkspaceTeamOAuth('jira', teamId),
  atlasUnbindJira: (teamId, bindingId) =>
    request(`${teamPath(teamId)}/jira-sites/${encodeURIComponent(bindingId)}`, 'DELETE'),
  atlasListSentryAccounts: async (teamId) =>
    (await request<{ accounts: SentryAccount[] }>(`${teamPath(teamId)}/sentry-accounts`)).accounts,
  atlasStartSentryOAuth: (teamId) => startWorkspaceTeamOAuth('sentry', teamId),
  atlasCancelSentryOAuth: (teamId) => cancelWorkspaceTeamOAuth('sentry', teamId),
  atlasUnbindSentry: (teamId, bindingId) =>
    request(`${teamPath(teamId)}/sentry-accounts/${encodeURIComponent(bindingId)}`, 'DELETE'),
  atlasListGitlabBindings: async (teamId) =>
    (await request<{ bindings: GitlabBinding[] }>(`${teamPath(teamId)}/gitlab-bindings`)).bindings,
  atlasStartGitlabOAuth: (teamId, hostUrl, clientId, clientSecret, scopes) =>
    startWorkspaceTeamOAuth('gitlab', teamId, { hostUrl, clientId, clientSecret, scopes }),
  atlasCancelGitlabOAuth: (teamId) => cancelWorkspaceTeamOAuth('gitlab', teamId),
  atlasUnbindGitlab: (teamId, bindingId) =>
    request(`${teamPath(teamId)}/gitlab-bindings/${encodeURIComponent(bindingId)}`, 'DELETE'),
  atlasListGitlabNamespaces: async (teamId) =>
    (await request<{ bindings: GitlabBindingNamespaces[] }>(`${gitlabPath(teamId)}/namespaces`)).bindings ?? [],
  atlasListGitlabProjects: async (teamId, bindingId, namespace) =>
    (await request<{ projects: GitlabProject[] }>(withQuery(`${gitlabPath(teamId, bindingId)}/projects`, { namespace: namespace || undefined }))).projects ?? [],
  atlasListGitlabMergeRequests: async (teamId, bindingId, projectId, state = 'opened') =>
    (await request<{ mergeRequests: GitlabMergeRequest[] }>(withQuery(`${gitlabPath(teamId, bindingId)}/projects/${projectId}/merge-requests`, { state }))).mergeRequests ?? [],
  atlasListGitlabPipelines: async (teamId, bindingId, projectId, page = 1) =>
    (await request<{ pipelines: GitlabPipeline[] }>(withQuery(`${gitlabPath(teamId, bindingId)}/projects/${projectId}/pipelines`, { page }))).pipelines ?? [],
  atlasListPlaudAccounts: async (teamId) =>
    (await request<{ accounts: PlaudAccount[] }>(`${teamPath(teamId)}/plaud-accounts`)).accounts ?? [],
  atlasStartPlaudOAuth: (teamId) => startWorkspaceTeamOAuth('plaud', teamId),
  atlasCancelPlaudOAuth: (teamId) => cancelWorkspaceTeamOAuth('plaud', teamId),
  atlasUnbindPlaud: (teamId, bindingId) =>
    request(`${teamPath(teamId)}/plaud-accounts/${encodeURIComponent(bindingId)}`, 'DELETE'),
  atlasGetPlaudAccountAccess: (teamId, bindingId) =>
    request(connectorAccessPath(teamId, 'plaud-accounts', bindingId)),
  atlasUpdatePlaudAccountAccess: (teamId, bindingId, access) =>
    request(connectorAccessPath(teamId, 'plaud-accounts', bindingId), 'PUT', access),
  atlasListTrelloIntegrations: async (teamId) =>
    (
      await request<{ integrations: TrelloIntegration[] }>(
        `${teamPath(teamId)}/trello-integrations`,
      )
    ).integrations ?? [],
  atlasStartTrelloOAuth: (teamId) => startWorkspaceTeamOAuth('trello', teamId),
  atlasCancelTrelloOAuth: (teamId) => cancelWorkspaceTeamOAuth('trello', teamId),
  atlasUnbindTrelloIntegration: (teamId, bindingId) =>
    request(`${teamPath(teamId)}/trello-integrations/${encodeURIComponent(bindingId)}`, 'DELETE'),
  atlasGetTrelloAccess: (teamId, bindingId) =>
    request(connectorAccessPath(teamId, 'trello-integrations', bindingId)),
  atlasUpdateTrelloAccess: (teamId, bindingId, access) =>
    request(connectorAccessPath(teamId, 'trello-integrations', bindingId), 'PUT', access),
  atlasListResendIntegrations: async (teamId) =>
    (await request<{ integrations: ResendIntegration[] }>(`${teamPath(teamId)}/resend-integrations`)).integrations ?? [],
  atlasBindResendIntegration: (teamId, label, apiKey, share) =>
    request(`${teamPath(teamId)}/resend-integrations`, 'POST', { label, apiKey, ...(share ? { share } : {}) }),
  atlasUnbindResendIntegration: (teamId, id) =>
    request(`${teamPath(teamId)}/resend-integrations/${encodeURIComponent(id)}`, 'DELETE'),
  atlasListTeamConnectors: async (teamId) => {
    const bundle = await request<TeamConnectorsBundle>(
      `${teamPath(teamId)}/connectors`,
      'GET',
      undefined,
      60_000,
    )

    return {
      ...bundle,
      tencent: normalizeAccountIds(bundle.tencent),
      aliyun: normalizeAccountIds(bundle.aliyun),
      volcengine: normalizeAccountIds(bundle.volcengine),
      azure: normalizeAccountIds(bundle.azure),
    }
  },
  atlasListPersonalCredentials: async () =>
    (await request<{ credentials: PersonalCredential[] }>('/personal-credentials')).credentials,
  atlasDeletePersonalCredential: (provider, teamId) =>
    request(
      withQuery(`/personal-credentials/${encodeURIComponent(provider)}`, { teamId }),
      'DELETE',
    ),
  atlasGetTeamGoogleClient: async (teamId) => {
    const data = await request<{ clientId: string | null; composio?: boolean }>(
      `${teamPath(teamId)}/google-oauth-client`,
    )
    return { clientId: data.clientId, composio: data.composio ?? false }
  },
  atlasSetTeamGoogleClient: async (teamId, clientId, clientSecret) => {
    await request(`${teamPath(teamId)}/google-oauth-client`, 'PUT', { clientId, clientSecret })
  },
  atlasDeleteTeamGoogleClient: (teamId) =>
    request(`${teamPath(teamId)}/google-oauth-client`, 'DELETE'),
  atlasListSonarqubeIntegrations: async (teamId) =>
    (await request<{ integrations?: SonarqubeIntegration[] }>(sonarqubePath(teamId)))
      .integrations ?? [],
  atlasBindSonarqubeIntegration: (teamId, label, baseUrl, token) =>
    request(sonarqubePath(teamId), 'POST', { label, baseUrl, token }),
  atlasListSonarqubeProjects: (teamId, id, page = 1, pageSize = 5) =>
    request(
      withQuery(`${sonarqubePath(teamId)}/${encodeURIComponent(id)}/projects`, { page, pageSize }),
    ),
  atlasUnbindSonarqubeIntegration: (teamId, id) =>
    request(`${sonarqubePath(teamId)}/${encodeURIComponent(id)}`, 'DELETE'),
  atlasListNotionIntegrations: async (teamId) =>
    (await request<{ integrations: NotionIntegration[] }>(notionPath(teamId))).integrations ?? [],
  atlasBindNotionIntegration: (teamId, label, token, share) =>
    request(notionPath(teamId), 'POST', { label, token, ...(share ? { share } : {}) }),
  atlasUnbindNotionIntegration: async (teamId, id) => {
    await request(`${notionPath(teamId)}/${encodeURIComponent(id)}`, 'DELETE')
  },
  atlasGetLarkInstallation: (teamId) => request(larkPath(teamId)),
  atlasGetLarkConnectionStatus: (teamId) => request(`${larkPath(teamId)}/status`),
  atlasBindLark: (teamId, input) => request(larkPath(teamId), 'PUT', input),
  atlasDisconnectLark: async (teamId) => {
    await request(larkPath(teamId), 'DELETE')
  },
  atlasListLarkChatMappings: async (teamId) =>
    (await request<{ mappings: LarkChatMapping[] }>(withQuery('/lark/mappings', { teamId }))).mappings ?? [],
  atlasListLarkAvailableChats: async (teamId) =>
    (await request<{ chats: LarkAvailableChat[] }>(withQuery('/lark/available-chats', { teamId }))).chats ?? [],
  atlasUpsertLarkChatMapping: async (teamId, input) =>
    (await request<{ mapping: LarkChatMapping }>('/lark/mappings', 'PUT', { teamId, ...input })).mapping,
  atlasDeleteLarkChatMapping: async (teamId, chatId) => {
    await request(withQuery(`/lark/mappings/${encodeURIComponent(chatId)}`, { teamId }), 'DELETE')
  },
  atlasListLarkUserMappings: async (teamId) =>
    (await request<{ mappings: LarkUserMapping[] }>(withQuery('/lark/user-mappings', { teamId }))).mappings ?? [],
  atlasDeleteLarkUserMapping: async (teamId, openId) => {
    await request(withQuery(`/lark/user-mappings/${encodeURIComponent(openId)}`, { teamId }), 'DELETE')
  },
  atlasCreateLarkPairCode: (teamId) => request('/lark/pair-code', 'POST', { teamId }),
  atlasGetBindingAccess: (teamId, collection, id) =>
    request(connectorAccessPath(teamId, collection, id)),
  atlasUpdateBindingAccess: (teamId, collection, id, access) =>
    request(connectorAccessPath(teamId, collection, id), 'PUT', access),
  atlasSetTeamBindingShareDefault: (teamId, share) =>
    request(`${teamPath(teamId)}/binding-share-default`, 'PUT', { share }),
} satisfies Partial<Window['api']>
