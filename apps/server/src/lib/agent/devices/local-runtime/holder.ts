import { randomUUID } from 'node:crypto'

import { logEvent } from '@/lib/observability'

import { reportedAgentsKey } from '../agent-registry'

import { RUNTIME_PRESENCE_HEARTBEAT_MS } from './presence'
import {
  desktopFrameSchema,
  holderChannel,
  parseJson,
  TUNNEL_STREAM_USER_LOCAL_STOP,
  tunnelModeOf,
} from './protocol'
import { createHolderReceiver } from './holder-receiver'
import { streamRelay } from './stream-relay'

import type { RuntimeTunnel, TunnelConnection, TunnelHolderDeps } from './holder-types'
import type { BoxMetrics } from '../metrics-schema'
import type { HolderMessage, LocalRuntimeStatus, TunnelMode } from './protocol'

export type { RuntimeTunnel, TunnelConnection, TunnelHolderDeps } from './holder-types'

const DEFAULT_IDLE_TIMEOUT_MS = 15_000
const DEFAULT_CHANNEL_TIMEOUT_MS = 60_000

export { TUNNEL_CLOSE_SUPERSEDED, TUNNEL_CLOSE_REVOKED } from './holder-receiver'
export const TUNNEL_CLOSE_IDLE = 4001

let openTunnels = 0

/** Computers whose tunnel this replica holds right now. */
export function connectedComputerCount(): number {
  return openTunnels
}

/**
 * Holds one desktop's reverse tunnel on this replica. Streams opened from any
 * replica arrive on the device's holder channel; frames for a stream go back on
 * that stream's own channel, so the replica running the conversation never
 * needs to reach the computer.
 */
export async function attachRuntimeTunnel(
  userId: string,
  deviceId: string,
  connection: TunnelConnection,
  deps: TunnelHolderDeps,
  /** The app holding this tunnel, from `x-atlas-client`; recorded on its presence. */
  client?: string,
): Promise<RuntimeTunnel> {
  const conn = randomUUID()
  const streams = new Map<string, { actorId: string; teamId: string; purpose: string }>() // who opened it, in which team, for what
  const channel = holderChannel(userId, deviceId)
  let status: LocalRuntimeStatus | undefined
  let recorded: string | undefined
  let recordedMode: TunnelMode | undefined
  let metrics: BoxMetrics | undefined
  let metricsReceivedAt: number | undefined
  const heartbeatMs = deps.heartbeatMs ?? RUNTIME_PRESENCE_HEARTBEAT_MS
  let lastFrameAt = Date.now()
  let lastEchoAt = lastFrameAt
  let presenceAt = 0
  let ended = false
  let heartbeat: ReturnType<typeof setInterval> | undefined
  let unsubscribe = () => {}

  const relay = streamRelay(deps.bus, streams, connection)
  const { toStream, usedAt } = relay
  const current = () => ({
    conn,
    // Fixed for the life of this tunnel: what opened it, not what it reports.
    ...(client ? { client } : {}),
    ...(status
      ? {
          mode: tunnelModeOf(status),
          ...(status.capabilities ? { capabilities: status.capabilities } : {}),
          status,
        }
      : {}),
    ...(metrics ? { metrics, metricsReceivedAt } : {}),
    usedAt: usedAt(),
    seenAt: Date.now(),
  })
  // The computer moves here on this tunnel's first frame; until then the old one serves (#3366).
  let claimed: Promise<unknown> | undefined
  const claim = () => {
    claimed = deps.presence.claim(userId, deviceId, conn, current()).then(async (previous) => {
      if (previous)
        await deps.bus.publish(
          channel,
          JSON.stringify({ t: 'supersede', conn, previous } satisfies HolderMessage),
        )
      if (!ended) deps.connectionChanged?.(userId, deviceId, true)
    })

    return claimed
  }
  const refreshPresence = () =>
    (claimed ? deps.presence.put(userId, deviceId, current()) : claim())
      .then((updated) => {
        if (updated === false) shut(TUNNEL_CLOSE_IDLE, 'Device presence expired')
      })
      .catch(() => shut(TUNNEL_CLOSE_IDLE, 'Device presence unavailable'))

  // Any frame shows the computer is alive. A pong queued behind data arrives late,
  // so pongs alone would read a busy tunnel as silent.
  const sawFrame = () => {
    lastFrameAt = Date.now()
    if (lastFrameAt - presenceAt < heartbeatMs) return
    presenceAt = lastFrameAt
    void refreshPresence()
  }

  const end = () => {
    if (ended) return
    ended = true
    openTunnels--
    clearInterval(heartbeat)
    heartbeat = undefined
    unsubscribe()
    for (const s of streams.keys())
      void toStream(s, { t: 'close', reason: 'The computer running this agent disconnected' })
    streams.clear()
    if (!claimed) return
    void deps.presence.clear(userId, deviceId, conn).catch(() => {})
    deps.connectionChanged?.(userId, deviceId, false)
  }
  // Every close is logged once with its reason, whichever side ended the tunnel, and the teams
  // whose streams it cut: a computer is in no team. Joined, since LogQL `| json` skips arrays.
  const cut = () => [...new Set([...streams.values()].map((s) => s.teamId))].join(',') || undefined
  const own = () => ({ team_ids: cut(), max_buffered_bytes: connection.backlog?.() })
  const logClosed = (code: number | undefined, reason: string, extra?: Record<string, unknown>) =>
    logEvent('info', 'agent.local_runtime.tunnel_closed', {
      user_id: userId,
      device_id: deviceId,
      code,
      reason,
      ...extra,
    })
  const shut = (code: number, reason: string) => {
    if (ended) return
    logClosed(code, reason, own())
    end()
    connection.close(code, reason)
  }

  const onHolderMessage = createHolderReceiver({
    userId,
    conn,
    connection,
    deps,
    streams,
    relay,
    shut,
    hasEnded: () => ended,
    readStatus: () => status,
    acknowledge: () => {
      lastEchoAt = Date.now()
    },
  })

  unsubscribe = await deps.bus.subscribe(channel, onHolderMessage)
  // The computer is pinged directly, so a slow Redis never reads as a dead computer. The bus
  // ping only checks this replica's subscription, which carries every stream, with a long window.
  heartbeat = setInterval(() => {
    if (Date.now() - lastFrameAt > (deps.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS))
      return shut(TUNNEL_CLOSE_IDLE, 'No frames from the computer')
    if (Date.now() - lastEchoAt > (deps.channelTimeoutMs ?? DEFAULT_CHANNEL_TIMEOUT_MS)) {
      // Only this tunnel ends; the bus replaces the shared subscription only if it is deaf too.
      deps.bus.reconnect?.()

      return shut(TUNNEL_CLOSE_IDLE, 'Device channel unavailable')
    }
    connection.send({ t: 'ping' })
    void deps.bus
      .publish(channel, JSON.stringify({ t: 'ping', conn } satisfies HolderMessage))
      .catch(() => {})
  }, heartbeatMs)

  logEvent('info', 'agent.local_runtime.tunnel_opened', { user_id: userId, device_id: deviceId })
  openTunnels++

  return {
    receive(raw) {
      if (ended) return
      const parsed = desktopFrameSchema.safeParse(parseJson(raw))

      if (!parsed.success) {
        // Paths only: the frame is the computer's own data.
        logEvent('warn', 'agent.local_runtime.frame_rejected', {
          user_id: userId,
          device_id: deviceId,
          issues: parsed.error.issues.map((issue) => issue.path.join('.')).join(', '),
        })

        return
      }
      const frame = parsed.data

      switch (frame.t) {
        case 'metrics':
          metrics = frame.metrics
          metricsReceivedAt = Date.now()
          // This write is also the heartbeat, so a 5-second report adds none.
          presenceAt = metricsReceivedAt
          void refreshPresence()
          deps.recordMetrics?.(userId, deviceId, frame.metrics)
          break
        case 'status': {
          const reported = frame.status
          const nextMode = tunnelModeOf(reported)
          const modeChanged =
            status !== undefined &&
            (nextMode !== tunnelModeOf(status) ||
              reported.projectProtocol !== status.projectProtocol ||
              reported.cuaProtocol !== status.cuaProtocol ||
              reported.localCua !== status.localCua ||
              reported.localExec !== status.localExec ||
              reported.localDownload !== status.localDownload ||
              reported.localUpload !== status.localUpload ||
              reported.browserDownload !== status.browserDownload ||
              reported.localBrowser !== status.localBrowser ||
              JSON.stringify(reported.capabilities ?? []) !==
                JSON.stringify(status.capabilities ?? []))
          const desktopsChanged =
            reported.desktopOpen !== status?.desktopOpen ||
            reported.desktopInputLease !== status?.desktopInputLease ||
            JSON.stringify(reported.desktops ?? []) !== JSON.stringify(status?.desktops ?? [])

          status = reported
          const agents = reportedAgentsKey(reported)

          if (deps.recordMode && nextMode !== recordedMode) {
            const recordMode = deps.recordMode

            recordedMode = nextMode
            void recordMode(userId, deviceId, nextMode).catch(() => {
              recordedMode = undefined
            })
          }

          if (deps.recordAgents && agents !== recorded) {
            const record = deps.recordAgents

            recorded = agents
            // Present first, then noted as seen: a Box never reads offline before it joined.
            void refreshPresence()
              .then(() => record(userId, deviceId, reported))
              .catch(() => {
                recorded = undefined
              })
          } else if (desktopsChanged || modeChanged) {
            // A viewer opens its WebSocket as soon as the host returns a display or updates capabilities.
            presenceAt = Date.now()
            void refreshPresence()
          }
          break
        }
        case 'user_local_stop': {
          const reason = frame.reason || 'user_local_stop'

          logEvent('warn', 'agent.local_runtime.user_local_stop', {
            user_id: userId,
            device_id: deviceId,
            ...(frame.s ? { stream_id: frame.s } : {}),
            reason,
          })
          deps.onUserLocalStop?.(userId, deviceId, reason)
          for (const [s, meta] of [...streams.entries()]) {
            if (frame.s ? s === frame.s : meta.purpose === 'cua') {
              streams.delete(s)
              void toStream(s, {
                t: 'close',
                code: TUNNEL_STREAM_USER_LOCAL_STOP,
                reason,
              })
            }
          }
          break
        }
        case 'pong': // Answers the heartbeat; it counts as liveness like every other frame.
          break
        case 'dropped':
          // The old tunnel died on the computer's side; its close never reached us.
          logClosed(frame.code, frame.reason, { closed_by: 'desktop', silent_ms: frame.silentMs })
          break
        case 'opened':
          if (streams.has(frame.s)) void toStream(frame.s, { t: 'opened' })
          break
        case 'data':
          if (streams.has(frame.s)) void toStream(frame.s, { t: 'data', d: frame.d })
          break
        case 'close':
          if (streams.delete(frame.s))
            void toStream(frame.s, {
              t: 'close',
              ...(frame.code === undefined ? {} : { code: frame.code }),
              ...(frame.reason ? { reason: frame.reason } : {}),
            })
      }
      sawFrame()
    },
    closed(code, reason) {
      if (!ended) logClosed(code, reason || 'The connection closed', own())
      end()
    },
  }
}
