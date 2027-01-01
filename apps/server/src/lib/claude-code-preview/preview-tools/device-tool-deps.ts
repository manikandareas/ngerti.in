import { recordDeviceExecAudit } from '@/lib/agent/devices/audit'
import { isDeviceBridge } from '@/lib/agent/devices/box-access'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { tunnelHasCapability, tunnelModeOf } from '@/lib/agent/devices/local-runtime/protocol'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'
import { requireShellAccess } from '@/lib/agent/devices/manage-access'
import { getAgentDevice, isActiveTeamMember } from '@/lib/agent/devices/store'
import { publishPreviewFrame } from '../run-frame-bridge'
import { verifyControl } from './native-control'
import { approveAppForComputerUse } from './local-cua-approval'
import { resolveAvailableDeviceToolTargets } from './local-exec'
import type { PreviewToolContext } from '../preview-tool-context'
import type { ToolResult } from '@/lib/mcp/protocol'

/** Covers a human approval (two minutes) plus the call itself. */
export const DEVICE_TOOL_TIMEOUT_MS = 4 * 60_000

export type DeviceMessage =
  | { t: 'elicit'; id: string; message: string; meta: Record<string, unknown> }
  | { t: 'result'; result: ToolResult }
  | { t: 'verify'; id: string }

export type DeviceToolDeps = {
  devices: (
    ctx: PreviewToolContext,
    purpose?: DeviceTool['purpose'],
  ) => Promise<{ deviceId: string; label: string; box?: boolean; bridge?: boolean }[]>
  isMember: (userId: string, teamId: string) => Promise<boolean>
  /** The device's transport owner when the actor may run commands on it now, else null. */
  owner: (
    ctx: PreviewToolContext,
    deviceId: string,
    purpose?: DeviceTool['purpose'],
  ) => Promise<string | null>
  // Re-read the live turn and current tunnel after both approvals.
  verifyControl?: (ctx: PreviewToolContext, deviceId: string) => Promise<boolean>
  connect: (
    ctx: PreviewToolContext,
    deviceId: string,
    ownerUserId: string,
    purpose: DeviceTool['purpose'],
    cuaProtocol?: 'native-v1',
    browserDownload?: true,
  ) => Pick<DeviceRuntimeSocket, 'addEventListener' | 'send' | 'close' | 'connect'>
  approve: (
    ctx: PreviewToolContext,
    request: { message: string; meta: Record<string, unknown>; liveControl?: true },
  ) => Promise<boolean>
  publish: typeof publishPreviewFrame
  audit: typeof recordDeviceExecAudit
  timeoutMs: number
}

/** A tool that sends one call frame to a device and waits for its result frame. */
export type DeviceTool = {
  name: string
  /** How errors name the tool to the model. */
  label: string
  purpose: 'cua' | 'browser'
  /** Why the arguments cannot make a call, if they cannot. */
  invalid: (args: Record<string, unknown>) => string | undefined
  /** The call frame's fields beyond session and turn. */
  frame: (
    args: Record<string, unknown>,
    ctx: PreviewToolContext,
  ) => Record<string, unknown> | Promise<Record<string, unknown>>
  /** What the device audit log records as the command. */
  audit: (args: Record<string, unknown>) => string
  errorReason: string
  noDevice: string
  unsupported: string
}

export const defaultDeviceToolDeps: DeviceToolDeps = {
  devices: (ctx, purpose) => resolveAvailableDeviceToolTargets(ctx, purpose ?? 'cua'),
  isMember: isActiveTeamMember,
  owner: async (ctx, deviceId, purpose) => {
    const conversationOwner = ctx.conversationOwnerUserId ?? ctx.userId
    // Check owner's own Device Bridge first: strictly private to ownerUserId, no local_exec required.
    const own = await getAgentDevice(ctx.userId, deviceId).catch(() => null)
    const ownPresence = own
      ? await runtimePresenceStore()
          .get(own.userId, own.deviceId)
          .catch(() => null)
      : null

    if (own && (isDeviceBridge(own) || tunnelModeOf(ownPresence?.status) === 'bridge')) {
      if (ctx.userId !== own.userId || conversationOwner !== own.userId) return null
      if (!(await isActiveTeamMember(ctx.userId, ctx.teamId))) return null
      if (purpose && !tunnelHasCapability(ownPresence?.status, purpose)) return null

      return own.userId
    }
    // Driving its screen or browser reaches what a shell does.
    const device = await requireShellAccess(conversationOwner, ctx.teamId, deviceId, 'exec').catch(
      () => null,
    )

    if (!device) return null
    const presence = await runtimePresenceStore()
      .get(device.userId, device.deviceId)
      .catch(() => null)

    if (isDeviceBridge(device) || tunnelModeOf(presence?.status) === 'bridge') {
      if (ctx.userId !== device.userId || conversationOwner !== device.userId) return null
      if (purpose && !tunnelHasCapability(presence?.status, purpose)) return null
    }

    return device.userId
  },
  verifyControl,
  connect: (ctx, deviceId, ownerUserId, purpose, cuaProtocol, browserDownload) =>
    new DeviceRuntimeSocket(
      {
        userId: ownerUserId,
        actorId: ctx.userId,
        deviceId,
        teamId: ctx.teamId,
        purpose,
        ...(cuaProtocol ? { cuaProtocol } : {}),
        ...(browserDownload ? { browserDownload } : {}),
      },
      { bus: tunnelBus(), presence: runtimePresenceStore() },
    ),
  approve: approveAppForComputerUse,
  publish: publishPreviewFrame,
  audit: recordDeviceExecAudit,
  timeoutMs: DEVICE_TOOL_TIMEOUT_MS,
}
