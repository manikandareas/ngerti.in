import { request } from './workspace-request.ts'

import type {
  CreateProviderConnectionInput,
  ProviderConnection,
  ProviderConnectionLoginStatus,
  UpdateProviderConnectionAccessInput,
  UpdateProviderConnectionInput,
  UserSandboxView,
} from './types/provider-connections.ts'

const base = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/providers`
const sandboxBase = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/sandbox`
const item = (teamId: string, connectionId: string) =>
  `${base(teamId)}/${encodeURIComponent(connectionId)}`

export const workspaceProviders = {
  atlasListProviderConnections: async (teamId: string) =>
    (await request<{ providers: ProviderConnection[] }>(base(teamId))).providers,
  atlasGetProviderConnection: async (teamId: string, connectionId: string) =>
    (await request<{ provider: ProviderConnection }>(item(teamId, connectionId))).provider,
  atlasCreateProviderConnection: async (teamId: string, input: CreateProviderConnectionInput) =>
    (await request<{ provider: ProviderConnection }>(base(teamId), 'POST', input)).provider,
  atlasUpdateProviderConnection: async (
    teamId: string,
    connectionId: string,
    patch: UpdateProviderConnectionInput,
  ) =>
    (await request<{ provider: ProviderConnection }>(item(teamId, connectionId), 'PATCH', patch))
      .provider,
  atlasUpdateProviderConnectionAccess: async (
    teamId: string,
    connectionId: string,
    access: UpdateProviderConnectionAccessInput,
  ) =>
    (
      await request<{ provider: ProviderConnection }>(
        `${item(teamId, connectionId)}/access`,
        'PUT',
        access,
      )
    ).provider,
  atlasDeleteProviderConnection: async (teamId: string, connectionId: string) => {
    await request(item(teamId, connectionId), 'DELETE')
  },
  atlasStartProviderConnectionLogin: async (teamId: string, connectionId: string) =>
    request<ProviderConnectionLoginStatus>(`${item(teamId, connectionId)}/login`, 'POST'),
  atlasGetProviderConnectionLogin: async (teamId: string, connectionId: string) =>
    request<ProviderConnectionLoginStatus>(`${item(teamId, connectionId)}/login`),
  atlasSubmitProviderConnectionLoginCode: async (
    teamId: string,
    connectionId: string,
    attemptId: string,
    code: string,
  ) =>
    request<ProviderConnectionLoginStatus>(`${item(teamId, connectionId)}/login/code`, 'POST', {
      attemptId,
      code,
    }),
  atlasCancelProviderConnectionLogin: async (
    teamId: string,
    connectionId: string,
    attemptId: string,
  ) => {
    await request(`${item(teamId, connectionId)}/login`, 'DELETE', { attemptId })
  },
  atlasGetUserSandbox: async (teamId: string) =>
    request<UserSandboxView>(sandboxBase(teamId)),
  atlasWakeUserSandbox: async (teamId: string) =>
    request<UserSandboxView>(`${sandboxBase(teamId)}/wake`, 'POST'),
  atlasPauseUserSandbox: async (teamId: string) =>
    request<UserSandboxView>(`${sandboxBase(teamId)}/pause`, 'POST'),
} satisfies Partial<Window['api']>
