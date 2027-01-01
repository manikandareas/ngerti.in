import { TUNNEL_STREAM_USER_LOCAL_STOP } from '@/lib/agent/devices/local-runtime/protocol'
import { describeDevices, pickDevice } from '@/lib/agent/tools-skilled/local-tools'
import { toolError } from '@/lib/mcp/protocol'
import { logError } from '@/lib/observability'
import { assertConversationSendable } from '@/routes/agent/team-scope'

import { nativeAction } from './native-control'

import type { PreviewToolContext } from '../preview-tool-context'
import type { DeviceToolDeps, DeviceMessage, DeviceTool } from './device-tool-deps'
import type { DeviceExecOutcome as DeviceOutcome } from '@/lib/agent/devices/audit'
import type { ToolResult } from '@/lib/mcp/protocol'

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
    // A native card describes the server-validated operation, never the
    // device's free-form metadata, replacement text or button contents.
    const native = verify ? nativeAction.parse(call.native) : undefined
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
        if (!['result', 'verify', 'elicit'].includes(message.t)) {
          finish('rejected')

          return
        }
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
      if (verify && approval !== undefined) {
        finish('rejected')

        return
      }
      approval = false
      void deps
        .approve(
          ctx,
          native
            ? {
                liveControl: true,
                message: `${native.action} · ${native.app}`,
                meta: { tool_params: { app: native.app, action: native.action } },
              }
            : { message: message.message, meta: message.meta },
        )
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
  const available = tool.purpose === 'browser' && screens.length > 0 ? screens : devices
  const preferred = bridges.length > 0 ? bridges : available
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
