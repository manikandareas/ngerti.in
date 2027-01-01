import { z } from 'zod'

import type { PreviewToolContext } from '../preview-tool-context'
import type { DeviceToolDeps } from './device-tool-deps'

const app = z
  .string()
  .max(100)
  .regex(/^[\p{L}\p{N}_][\p{L}\p{N} ._+-]*$/u)

export const nativeOperation = z.strictObject({
  app,
  action: z.enum(['inspect', 'read', 'click', 'type']),
})

const plain = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((v) => !v.includes('\0'))

export const nativeAction = z.discriminatedUnion('action', [
  z.strictObject({ app, action: z.literal('inspect') }),
  z.strictObject({ app, action: z.literal('read') }),
  z.strictObject({ app, action: z.literal('type'), text: plain(2048) }),
  z.strictObject({ app, action: z.literal('click'), button: plain(120) }),
])

// The session identifies the persistent Bot. A group targets the active channel,
// never a caller-supplied thread. Re-read bindings after the native dialog.
export function nativeBinding(ctx: PreviewToolContext, deviceId: string, deps: DeviceToolDeps) {
  const { userId, teamId, sessionId, streamId, turnKey } = ctx

  if (!streamId || !turnKey || (ctx.conversationOwnerUserId ?? userId) !== userId) return
  const threadId = ctx.activeChannelId ?? ctx.groupRoutineChannelId ?? sessionId

  return {
    scope: { userId, teamId, deviceId, botId: sessionId, threadId, streamId, turnKey },
    current: async () => {
      try {
        const [allowed, owner, devices, member] = await Promise.all([
          deps.verifyControl?.(ctx, deviceId),
          deps.owner(ctx, deviceId, 'cua'),
          deps.devices(ctx, 'cua'),
          deps.isMember(userId, teamId),
        ])

        return (
          allowed === true &&
          member &&
          owner === userId &&
          devices.some((d) => d.deviceId === deviceId && !d.box)
        )
      } catch {
        return false
      }
    },
  }
}

export async function verifyControl(ctx: PreviewToolContext, deviceId: string) {
  const { userId, sessionId, teamId, streamId } = ctx

  if (!streamId || !ctx.turnKey) return false
  const [
    { verifiedTurn },
    { agentRuns, agentRunKey },
    { redisEnabled, withRedis },
    { cancellationKey },
    { runtimePresenceStore },
    { tunnelHasCapability },
    { assertConversationSendable },
  ] = await Promise.all([
    import('@/lib/agent/verified-turn'),
    import('@/routes/agent/run-registry'),
    import('@/lib/redis'),
    import('@/lib/agent/run-store/shared'),
    import('@/lib/agent/devices/local-runtime/presence'),
    import('@/lib/agent/devices/local-runtime/protocol'),
    import('@/routes/agent/team-scope'),
  ])
  const [turn, presence, conversation, cancelled] = await Promise.all([
    verifiedTurn({ ownerId: userId, sessionId, teamId }, streamId, userId, ctx.turnKey),
    runtimePresenceStore().get(userId, deviceId),
    assertConversationSendable(sessionId, userId, teamId),
    redisEnabled() ? withRedis((c) => c.exists(cancellationKey(userId, streamId))) : 0,
  ])
  const run = agentRuns.get(agentRunKey(userId, streamId))
  const binding = conversation?.claudeCodePreviewContext

  if (
    !turn ||
    cancelled !== 0 ||
    run?.abortController.signal.aborted ||
    run?.done ||
    !binding ||
    binding.activeChannelId !== ctx.activeChannelId ||
    binding.groupRoutineChannelId !== ctx.groupRoutineChannelId ||
    !presence?.status?.localCua ||
    presence.status.cuaProtocol !== 'native-v1' ||
    !tunnelHasCapability(presence.status, 'cua')
  )
    return false
  const channel = ctx.activeChannelId ?? ctx.groupRoutineChannelId

  if (channel) {
    const { memberChannel } = await import('./channel-context')

    await memberChannel(ctx, channel)
  }

  return true
}
