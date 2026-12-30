// Dispatch local browser and computer tools through the owner's device tunnel.
import { randomUUID } from 'node:crypto'

import { TUNNEL_STREAM_USER_LOCAL_STOP } from '@/lib/agent/devices/local-runtime/protocol'
import { describeDevices, pickDevice } from '@/lib/agent/tools-skilled/local-tools'
import { toolError } from '@/lib/mcp/protocol'
import { logError } from '@/lib/observability'
import { assertConversationSendable } from '@/routes/agent/team-scope'

import { nativeBinding, nativeAction } from './native-control'
import { defaultDeviceToolDeps } from './device-tool-deps'
import { deliverReplay } from './replay-transfer'
import { clearDevicePreview, observeDevice } from './live-preview'

import type { PreviewToolContext } from '../preview-tool-context'
import type { DeviceToolDeps, DeviceMessage, DeviceTool } from './device-tool-deps'
import type { DeviceExecOutcome as DeviceOutcome } from '@/lib/agent/devices/audit'
import type { ToolResult } from '@/lib/mcp/protocol'

/** Screenshots go to the model, not into the conversation's stored frames. */
function framesOutput(result: ToolResult): unknown {
  return result.content.map((part) =>
    part.type === 'image' ? { type: 'image', mimeType: part.mimeType } : part,
  )
}

export function dispatch(
  ctx: PreviewToolContext,
  socket: ReturnType<DeviceToolDeps['connect']>,
  call: Record<string, unknown>,
  deps: DeviceToolDeps,
  verify?: () => Promise<boolean>,
): Promise<{ status: DeviceOutcome; result?: ToolResult; userLocalStop?: boolean }> {
  return new Promise((resolve) => {
    let settled = false
    let approval: boolean | undefined
    let checking = false
    const finish = (status: DeviceOutcome, result?: ToolResult, userLocalStop?: boolean) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      socket.close()
      resolve({
        status,
        ...(result ? { result } : {}),
        ...(userLocalStop ? { userLocalStop: true } : {}),
      })
    }
    const timer = setTimeout(() => {
      finish('timeout')
    }, deps.timeoutMs)

    socket.addEventListener('open', () => {
      socket.send(
        JSON.stringify({
          t: 'call',
          session: ctx.sessionId,
          // Background turns have no key; the App only needs it stable within one.
          turn: ctx.turnKey ?? ctx.sessionId,
          ...call,
        }),
      )
    })
    socket.addEventListener('close', (event) => {
      if (event.code === TUNNEL_STREAM_USER_LOCAL_STOP || event.reason === 'user_local_stop') {
        finish('rejected', undefined, true)

        return
      }
      finish('device_offline')
    })
    socket.addEventListener('message', (event) => {
      let message: DeviceMessage

      try {
        message = JSON.parse(String(event.data)) as DeviceMessage
      } catch {
        finish('error')

        return
      }
      if (message.t === 'result') {
        finish('ok', message.result)

        return
      }
      if (message.t === 'verify') {
        if (!verify || approval !== true || checking) {
          finish('rejected')
          return
        }
        checking = true
        void verify()
          .catch(() => false)
          .then((accept) => {
            if (!settled) socket.send(JSON.stringify({ t: 'verified', id: message.id, accept }))
          })
        return
      }
      if (message.t !== 'elicit' || (verify && approval !== undefined)) {
        finish('rejected')
        return
      }
      approval = false
      void deps
        .approve(ctx, message)
        .catch((error: unknown) => {
          logError('agent.local_cua.approval_failed', error, { session_id: ctx.sessionId })

          return false
        })
        .then((accept) => {
          approval = accept
          if (!settled) socket.send(JSON.stringify({ t: 'elicit-reply', id: message.id, accept }))
        })
    })
    void socket.connect()
  })
}

/** The device this call may drive, or the error that explains why none. */
export async function resolveDevice(
  ctx: PreviewToolContext,
  tool: DeviceTool,
  requested: string | undefined,
  deps: DeviceToolDeps,
): Promise<string | ToolResult> {
  if (!(await assertConversationSendable(ctx.sessionId, ctx.userId, ctx.teamId)))
    return toolError('This conversation is no longer available.')
  const devices = await deps.devices(ctx, tool.purpose)

  if (devices.length === 0) return toolError(tool.noDevice)
  // Prefer the user's own screen / Device Bridge when no specific device was requested.
  const bridges = !requested ? devices.filter((device) => device.bridge) : []
  const screens = !requested ? devices.filter((device) => !device.box) : []
  const preferred =
    bridges.length > 0
      ? bridges
      : tool.purpose === 'browser' && screens.length > 0
        ? screens
        : devices
  const deviceId = pickDevice(preferred, requested)

  if (!deviceId) {
    const problem = requested
      ? `Device ${requested} is not available`
      : 'Multiple devices are available'

    return toolError(`${problem}; pass device=<deviceId>, one of: ${describeDevices(devices)}.`)
  }
  if (!(await deps.isMember(ctx.userId, ctx.teamId)))
    return toolError('You are no longer a member of this team.')

  return deviceId
}

// Older hosts route unknown browser actions to their screen-only fallback.
const LEGACY_NO_SCREEN =
  'This computer runs Ngertiin without a screen, so its tabs cannot be shown; take a screenshot instead.'
const REPLAY_UPDATE = 'Update and relaunch Ngertiin Desktop before retrying Browser Replay.'

function checkHost(
  args: Record<string, unknown>,
  result: ToolResult,
  replayStarted: unknown,
): ToolResult {
  const replayOpen = args.action === 'open' && args.replay === true
  const start = args.action === 'replay_start'

  if (
    ['act', 'read'].includes(String(args.action)) &&
    result.content.some((part) => part.type === 'text' && part.text === LEGACY_NO_SCREEN)
  )
    return toolError(
      'This computer runs an older Ngertiin without act and read. Until the user updates it, use snapshot, pass its refs as selector to click, then type without selector, and eval to select an option or read text.',
    )

  // Those hosts also type into whatever has focus, whichever control was named.
  if (
    args.action === 'type' &&
    args.selector &&
    result.content[0]?.type === 'text' &&
    result.content[0].text === 'Done'
  )
    return toolError(
      'This computer runs an older Ngertiin that ignored selector, so the text went to whatever had focus. Check the page, click the field, then type without selector.',
    )

  if (!replayOpen && !start && args.action !== 'replay_stop') return result
  if (result.isError) {
    if (result.content.some((part) => part.type === 'text' && part.text === LEGACY_NO_SCREEN))
      return toolError(`This host does not support Browser Replay. ${REPLAY_UPDATE}`)

    return result
  }
  if (replayStarted === true) return result
  if (start) return toolError(`Browser Replay recording was not confirmed. ${REPLAY_UPDATE}`)
  if (replayOpen)
    result.content.push({
      type: 'text',
      text: `Warning: The tab opened, but Browser Replay recording was not confirmed. ${REPLAY_UPDATE}`,
    })

  return result
}

export function createDeviceToolHandler(
  ctx: PreviewToolContext,
  tool: DeviceTool,
  deps: DeviceToolDeps = defaultDeviceToolDeps,
) {
  return async (args: Record<string, unknown>): Promise<ToolResult> => {
    const invalid = tool.invalid(args)

    if (invalid) return toolError(invalid)
    const target = await resolveDevice(
      ctx,
      tool,
      typeof args.device === 'string' ? args.device : undefined,
      deps,
    )

    if (typeof target !== 'string') return target
    const deviceId = target
    // Rechecked on every call: a revoked person loses the next action.
    const ownerUserId = await deps.owner(ctx, deviceId, tool.purpose)

    if (!ownerUserId) return toolError('This device is not available to you.')

    const computerUse = tool.name === 'local_cua'
    const native =
      computerUse && args.native !== undefined ? nativeAction.parse(args.native) : undefined
    const binding = native && nativeBinding(ctx, deviceId, deps)
    if (native && (ownerUserId !== ctx.userId || !binding || !(await binding.current())))
      return toolError(
        'This native operation requires your active run and an authorized personal desktop with a working stop shortcut.',
      )
    const browser = tool.name === 'local_browser'
    const ownRun =
      ownerUserId === ctx.userId &&
      !ctx.sharedChannel &&
      ctx.streamId &&
      (ctx.conversationOwnerUserId ?? ctx.userId) === ctx.userId

    const download = browser && args.action === 'download'
    if (download && !ownRun)
      return toolError('Downloading requires a private run on your own computer.')
    if (
      browser &&
      (args.replay || args.action === 'replay_start' || args.action === 'replay_stop') &&
      !ownRun
    )
      return toolError('Recording requires a private run on your own computer.')
    if (tool.name === 'local_browser' && args.action === 'fill') clearDevicePreview(ctx)

    const toolCallId = `ngertiin-${randomUUID()}`
    const requestedAt = new Date()

    await deps
      .publish(ctx, {
        type: 'tool-input-available',
        toolCallId,
        toolName: tool.name,
        input: computerUse
          ? { title: native ? `${native.action} · ${native.app}` : 'Computer Use' }
          : args,
      })
      .catch(() => {})
    const intent = {
      operationId: toolCallId,
      ownerUserId,
      deviceId,
      actorUserId: ctx.userId,
      conversationOwnerUserId: ctx.conversationOwnerUserId ?? ctx.userId,
      origin: ctx.turnOrigin ?? ('user' as const),
      teamId: ctx.teamId,
      sessionId: ctx.sessionId,
      command: tool.audit(args),
      requestedAt,
    }

    await deps.audit({ ...intent, outcome: 'unknown', finishedAt: null })
    const socket = deps.connect(
      ctx,
      deviceId,
      ownerUserId,
      tool.purpose,
      binding ? 'native-v1' : undefined,
      download ? true : undefined,
    )
    const { status, result, userLocalStop } = await dispatch(
      ctx,
      socket,
      {
        ...(await tool.frame(args, ctx)),
        ...(binding ? { scope: binding.scope } : {}),
        ...(browser && ctx.streamId ? { replayRun: ctx.streamId } : {}),
      },
      deps,
      binding?.current,
    )

    await deps.audit({
      ...intent,
      dispatchedAt: requestedAt,
      finishedAt: new Date(),
      outcome: status,
      ...(userLocalStop
        ? { reason: 'user_local_stop' }
        : result?.isError
          ? { reason: tool.errorReason }
          : {}),
    })
    // Host routing information must never appear in the transcript or the model result.
    const envelope = result as
      | (ToolResult & { browserViews?: unknown; replayFile?: unknown; replayStarted?: unknown })
      | undefined
    const { browserViews, replayFile, replayStarted } = envelope ?? {}

    if (envelope) {
      delete envelope.browserViews
      delete envelope.replayFile
      delete envelope.replayStarted
    }
    let final =
      result ??
      toolError(
        userLocalStop
          ? 'Stopped by user via local Panic Stop (user_local_stop). Do not retry Computer Use unless the user explicitly asks again.'
          : status === 'timeout'
            ? `Timed out waiting for ${tool.label} on the device.`
            : tool.unsupported,
      )

    if (browser && result) final = checkHost(args, result, replayStarted)

    if (
      ownerUserId === ctx.userId &&
      !native &&
      (tool.name === 'local_cua' || tool.name === 'local_browser')
    ) {
      observeDevice(
        ctx,
        deviceId,
        tool.purpose,
        args,
        final,
        async (tab) => {
          const view = deps.connect(ctx, deviceId, ownerUserId, 'browser')
          const reply = await dispatch(
            ctx,
            view,
            { action: 'screenshot', team: ctx.teamId, tab },
            {
              ...deps,
              timeoutMs: 4500,
              approve: async () => false,
            },
          )

          return reply.result
        },
        browserViews,
      )
    }

    if (
      browser &&
      ownRun &&
      replayFile &&
      !final.isError &&
      ['replay_stop', 'close'].includes(String(args.action))
    ) {
      final = await deliverReplay(ctx, replayFile, deviceId, deps, dispatch)
    }
    await deps
      .publish(
        ctx,
        final.isError
          ? {
              type: 'tool-output-error',
              toolCallId,
              errorText: computerUse
                ? userLocalStop
                  ? 'Stopped locally by the user.'
                  : 'Computer Use did not complete.'
                : final.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n'),
            }
          : {
              type: 'tool-output-available',
              toolCallId,
              output: computerUse ? { completed: true } : framesOutput(final),
            },
      )
      .catch(() => {})

    return final
  }
}

export { DEVICE_TOOL_TIMEOUT_MS, defaultDeviceToolDeps } from './device-tool-deps'
export type { DeviceToolDeps, DeviceTool } from './device-tool-deps'
