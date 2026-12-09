import { request } from './workspace-request.ts'

import type {
  CreateProviderConnectionInput,
  ProviderConnection,
  UpdateProviderConnectionAccessInput,
  UpdateProviderConnectionInput,
} from './types/provider-connections.ts'

const base = (teamId: string) => `/teams/${encodeURIComponent(teamId)}/providers`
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
} satisfies Partial<Window['api']>
