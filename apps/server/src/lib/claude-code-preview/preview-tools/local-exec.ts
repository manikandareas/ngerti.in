// `local_exec` needs to know, per conversation, which devices are currently
// selected AND online AND opted in — that set changes turn to turn (a device
// can go offline mid-conversation), so it's resolved fresh on every MCP
// tools-list/call rather than baked into a static module like the other
// local tools. It is relayed to the owner's device, so unlike those tools it
// does not depend on the sending client's `localTools` capability.
import { isDeviceBridge } from '@/lib/agent/devices/box-access'
import { wakeBox } from '@/lib/agent/devices/box-instabox'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { tunnelHasCapability, tunnelModeOf } from '@/lib/agent/devices/local-runtime/protocol'
import { requireShellAccess } from '@/lib/agent/devices/manage-access'
import { isActiveTeamMember, listAgentDevicesForUser } from '@/lib/agent/devices/store'
import { createLocalDownloadTool } from '@/lib/agent/tools-skilled/local-download'
import { createLocalExecTool } from '@/lib/agent/tools-skilled/local-tools'
import { createLocalUploadTool } from '@/lib/agent/tools-skilled/local-upload'
import { getAgentCredentialOptions } from '@/routes/agent/credential-options'
import { getAgentCredentialAccess } from '@/routes/agent-sessions/shared'

import { toolModuleFromAiSdkTools } from './ai-sdk-adapter'

import type { PreviewToolContext, PreviewToolModule } from '../preview-tool-context'
import type { TunnelCapability } from '@/lib/agent/devices/local-runtime/protocol'
import type { ShellPurpose } from '@/lib/agent/devices/manage-access'
import type { LocalExecDevice } from '@/lib/agent/tools-skilled/local-tools'
import type { AgentRef } from '@/lib/agents/identity'

/** `box`: a Ngertiin computer, whose screen nobody sits at. */
export type AvailableDevice = LocalExecDevice & { box?: boolean; bridge?: boolean }

/** Only computers the conversation's owner may open this shell on are offered. */
export async function resolveAvailableLocalExecDevices(
  ctx: PreviewToolContext,
  purpose: ShellPurpose = 'exec',
): Promise<AvailableDevice[]> {
  const userId = ctx.conversationOwnerUserId ?? ctx.userId
  const agent: AgentRef = {
    userId,
    sessionId: ctx.sessionId,
    ...(ctx.conversationOwnerUserId
      ? { conversationOwnerUserId: ctx.conversationOwnerUserId }
      : {}),
  }
  const [access, options] = await Promise.all([
    getAgentCredentialAccess(agent, ctx.teamId),
    getAgentCredentialOptions(ctx.teamId, userId),
  ])
  const selected = new Set(access.deviceIds)

  // Sharing delegates this conversation's selected devices, not computer-wide access.
  const devices = await Promise.all(
    options.devices
      .filter((device) => selected.has(device.deviceId))
      .map(async (device): Promise<AvailableDevice | null> => {
        if (!device.available && !device.box?.ready) return null
        // A device removed or unshared since the list was read is just not offered.
        const target = await requireShellAccess(userId, ctx.teamId, device.deviceId, purpose).catch(
          () => null,
        )

        if (!target?.allowLocalExec) return null
        const presence = await runtimePresenceStore().get(target.userId, device.deviceId)
        const bridge = isDeviceBridge(target) || tunnelModeOf(presence?.status) === 'bridge'

        if (bridge) {
          // A Device Bridge is strictly private to its owner and only executes when `exec` is advertised.
          if (ctx.userId !== target.userId || userId !== target.userId) return null
          if (!tunnelHasCapability(presence?.status, 'exec')) return null
        }
        // Only a computer whose runtime can open a terminal is offered one; a Box's cannot.
        if (purpose === 'terminal') {
          if (presence?.status?.localTerminal !== true) return null
        }

        return {
          deviceId: device.deviceId,
          label: device.label,
          ownerUserId: target.userId,
          ...(device.box ? { box: true } : {}),
          ...(bridge ? { bridge: true } : {}),
          ...(!device.available
            ? {
                wake: async () => {
                  const current = await requireShellAccess(
                    userId,
                    ctx.teamId,
                    device.deviceId,
                    purpose,
                  )

                  return current.allowLocalExec && wakeBox(current.userId, current.deviceId)
                },
              }
            : {}),
        }
      }),
  )

  return devices.filter((device): device is AvailableDevice => device !== null)
}

/**
 * Resolves the actor's own online Desktop Device Bridges advertising `capability`.
 * Strictly owner-private: only sessions where `ctx.userId === ownerId` and
 * `(ctx.conversationOwnerUserId ?? ctx.userId) === ownerId` (in an active team) qualify.
 */
export async function resolveOwnerBridgeDevices(
  ctx: PreviewToolContext,
  capability: TunnelCapability,
): Promise<AvailableDevice[]> {
  const conversationOwner = ctx.conversationOwnerUserId ?? ctx.userId

  if (ctx.userId !== conversationOwner) return []
  if (!(await isActiveTeamMember(ctx.userId, ctx.teamId))) return []

  const ownDevices = (await listAgentDevicesForUser(ctx.userId)).filter((d) => !d.box)
  const resolved = await Promise.all(
    ownDevices.map(async (device): Promise<AvailableDevice | null> => {
      const presence = await runtimePresenceStore().get(device.userId, device.deviceId)

      if (!presence?.status) return null
      const bridge = isDeviceBridge(device) || tunnelModeOf(presence.status) === 'bridge'

      if (!bridge) return null
      if (!tunnelHasCapability(presence.status, capability)) return null

      return {
        deviceId: device.deviceId,
        label: device.label,
        ownerUserId: device.userId,
        bridge: true,
      }
    }),
  )

  return resolved.filter((device): device is AvailableDevice => device !== null)
}

/**
 * Eligible target devices for `local_cua` or `local_browser`: includes both the conversation's
 * selected full-runtime devices and the owner's active Desktop Device Bridge advertising that capability.
 */
export async function resolveAvailableDeviceToolTargets(
  ctx: PreviewToolContext,
  purpose: 'cua' | 'browser' = 'cua',
): Promise<AvailableDevice[]> {
  const [execDevices, bridgeDevices] = await Promise.all([
    resolveAvailableLocalExecDevices(ctx, 'exec'),
    resolveOwnerBridgeDevices(ctx, purpose),
  ])
  const seen = new Set<string>()
  const merged: AvailableDevice[] = []

  for (const device of [...bridgeDevices, ...execDevices]) {
    if (seen.has(device.deviceId)) continue
    seen.add(device.deviceId)
    merged.push(device)
  }

  return merged
}

export async function localExecToolModule(ctx: PreviewToolContext): Promise<PreviewToolModule> {
  // A terminal may open where commands may not: on a Box its owner lets users open one on.
  const [execDevices, fileBridgeDevices] = await Promise.all([
    resolveAvailableLocalExecDevices(ctx),
    resolveOwnerBridgeDevices(ctx, 'files'),
  ])
  const fileDevices: AvailableDevice[] = [...execDevices]

  for (const bridge of fileBridgeDevices) {
    if (!fileDevices.some((device) => device.deviceId === bridge.deviceId)) fileDevices.push(bridge)
  }
  const turn = {
    userId: ctx.userId,
    conversationOwnerUserId: ctx.conversationOwnerUserId,
    teamId: ctx.teamId,
    sessionId: ctx.sessionId,
    origin: ctx.turnOrigin ?? 'user',
  }

  return toolModuleFromAiSdkTools({
    local_upload: createLocalUploadTool(fileDevices, turn),
    local_download: createLocalDownloadTool(fileDevices, turn),
    local_exec: createLocalExecTool(execDevices, {
      userId: ctx.userId,
      ...(ctx.conversationOwnerUserId
        ? { conversationOwnerUserId: ctx.conversationOwnerUserId }
        : {}),
      teamId: ctx.teamId,
      sessionId: ctx.sessionId,
      origin: ctx.turnOrigin ?? 'user',
    }),
  })
}
