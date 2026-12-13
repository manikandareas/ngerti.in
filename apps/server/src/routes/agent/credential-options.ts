import { isDeviceBridge, listAccessibleDevices } from '@/lib/agent/devices/box-access'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { tunnelHasCapability, tunnelModeOf } from '@/lib/agent/devices/local-runtime/protocol'
import { isDevicePresent } from '@/lib/agent/devices/presence'
import { isActiveTeamMember } from '@/lib/agent/devices/store'
import { parseObjectId } from '@/lib/objectid'
import { listComposioConnections, publicConnection } from '@/lib/composio-connectors'
import { ownPersonalCredentialOptions } from '@/lib/personal-credentials/handout'
import { teamByosBindings } from '@/models'

import { connectorCredentialOptions, emptyConnectorCredentialOptions } from './credential-options-connectors'

import type { AgentCredentialOptions } from './types'

// The user's own devices, in a team they belong to; no team means no devices.
// Offline ones are listed too, so a selection is what the user ticked, not what
// happened to be online when it was saved. Use checks `available`.
export async function resolveDeviceOptions(
  userId: string,
  teamId: string | undefined,
): Promise<AgentCredentialOptions['devices']> {
  if (!teamId || !(await isActiveTeamMember(userId, teamId))) return []
  const devices = await listAccessibleDevices(userId, teamId)

  return await Promise.all(
    devices.map(async (device) => {
      const presence = await runtimePresenceStore().get(device.userId, device.deviceId)
      const bridge = isDeviceBridge(device) || tunnelModeOf(presence?.status) === 'bridge'
      const bridgeReady =
        bridge &&
        Boolean(presence) &&
        (tunnelHasCapability(presence?.status, 'cua') ||
          tunnelHasCapability(presence?.status, 'browser') ||
          tunnelHasCapability(presence?.status, 'files'))

      return {
        deviceId: device.deviceId,
        label: device.label,
        platform: device.platform,
        available:
          bridgeReady ||
          (device.allowLocalExec && (await isDevicePresent(device.userId, device.deviceId))),
        // A Box with a machine can be woken when it is offline; a person's computer cannot.
        ...(device.box ? { box: { ready: Boolean(device.box.sandboxId) } } : {}),
      }
    }),
  )
}

export async function getAgentCredentialOptions(
  teamId: string | undefined,
  userId: string,
): Promise<AgentCredentialOptions> {
  const empty: AgentCredentialOptions = {
      awsRoles: [],
      gcpServiceAccounts: [],
      linodeAccounts: [],
      hetznerAccounts: [],
      tencentAccounts: [],
      aliyunAccounts: [],
      volcengineAccounts: [],
      azureAccounts: [],
      huaweiAccounts: [],
      onpremClusters: [],
      betterStackIntegrations: [],
      uptimeKumaInstances: [],
      linearWorkspaces: [],
      jiraSites: [],
      asanaAccounts: [],
      sentryAccounts: [],
      tailscaleClients: [],
      zeaburProviders: [],
      vantaIntegrations: [],
      secureframeIntegrations: [],
      resendIntegrations: [],
      personalCredentials: [],
      devices: [],
      ...emptyConnectorCredentialOptions(),
    }

  if (!teamId) return empty
  const teamObjectId = parseObjectId(teamId, 'teamId')
  const doc = await teamByosBindings().findOne(
    { _id: teamObjectId },
    {
      projection: { instaboxAccounts: 1, githubInstallations: 1 },
    },
  )
  const [devices, personalCredentials, activeMember] = await Promise.all([
    resolveDeviceOptions(userId, teamId),
    ownPersonalCredentialOptions(userId, teamId),
    isActiveTeamMember(userId, teamId),
  ])

  return {
    ...empty,
    personalCredentials,
    devices,
    githubInstallations: activeMember
      ? connectorCredentialOptions(doc, userId).githubInstallations
      : [],
    composioConnections: (await listComposioConnections(teamId, userId, true)).map(publicConnection),
    instaboxAccounts: (doc?.instaboxAccounts ?? []).map((binding) => ({
      accountId: binding.id.toHexString(),
      label: binding.label,
    })),
  }
}

// The default access a conversation gets when the caller made no explicit
// selection: everything the user may use. Resend is the one exception — see
// below.
