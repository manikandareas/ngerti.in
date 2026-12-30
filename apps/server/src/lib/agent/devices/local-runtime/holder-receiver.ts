import {
  supportsBrowserDownload,
  supportsWindowsProjects,
  capabilityForPurpose,
  parseJson,
  tunnelHasCapability,
  tunnelModeOf,
} from './protocol'
import type { TunnelConnection, TunnelHolderDeps } from './holder-types'
import type { HolderMessage, LocalRuntimeStatus } from './protocol'
import type { streamRelay } from './stream-relay'

export const TUNNEL_CLOSE_SUPERSEDED = 4000
export const TUNNEL_CLOSE_REVOKED = 4003

type HolderReceiver = {
  userId: string
  conn: string
  connection: TunnelConnection
  deps: Pick<TunnelHolderDeps, 'isMember'>
  streams: Map<string, { actorId: string; teamId: string; purpose: string }>
  relay: ReturnType<typeof streamRelay>
  shut: (code: number, reason: string) => void
  hasEnded: () => boolean
  readStatus: () => LocalRuntimeStatus | undefined
  acknowledge: () => void
}

/** Check current membership and capabilities before relaying a new stream. */
export function createHolderReceiver({
  userId,
  conn,
  connection,
  deps,
  streams,
  relay,
  shut,
  hasEnded,
  readStatus,
  acknowledge,
}: HolderReceiver) {
  const { toStream, toComputer } = relay
  const openStream = async (message: Extract<HolderMessage, { t: 'open' }>) => {
    // The person acting must still be in the team; the owner's membership is irrelevant.
    const allowed = await deps.isMember(message.actorId, message.teamId).catch(() => false)

    if (hasEnded()) return
    if (!allowed) {
      await toStream(message.s, { t: 'close', reason: 'You are not in this team' })

      return
    }
    const status = readStatus()

    if (status && tunnelModeOf(status) === 'bridge' && message.actorId !== userId) {
      await toStream(message.s, {
        t: 'close',
        code: 4003,
        reason: 'This Device Bridge is strictly private to its owner',
      })

      return
    }
    if (
      message.projectProtocol !== undefined &&
      (message.purpose !== 'exec' ||
        message.projectProtocol !== 'windows-v1' ||
        !supportsWindowsProjects(status))
    ) {
      await toStream(message.s, {
        t: 'close',
        code: 4400,
        reason: 'Update the desktop to use Windows projects.',
      })

      return
    }
    if (
      (message.purpose === 'cua' &&
        (message.cuaProtocol !== status?.cuaProtocol || status?.localCua !== true)) ||
      (message.cuaProtocol !== undefined &&
        (message.cuaProtocol !== 'native-v1' ||
          message.actorId !== userId ||
          message.purpose !== 'cua'))
    ) {
      await toStream(message.s, {
        t: 'close',
        code: 4400,
        reason: 'This computer does not support the requested control protocol.',
      })
      return
    }
    // A transfer can be disabled while the open request waits on team
    // membership. The shared files capability also covers other operations.
    if (
      (message.purpose === 'upload' && status?.localUpload !== true) ||
      (message.purpose === 'download' && status?.localDownload !== true) ||
      (message.browserDownload !== undefined &&
        (message.browserDownload !== true ||
          message.purpose !== 'browser' ||
          message.actorId !== userId ||
          !supportsBrowserDownload(status)))
    ) {
      await toStream(message.s, { t: 'close', code: 4400, reason: 'File transfer is disabled.' })
      return
    }
    const requiredCap = capabilityForPurpose(message.purpose)

    if (
      status &&
      requiredCap &&
      (tunnelModeOf(status) === 'bridge' || status.capabilities !== undefined) &&
      !tunnelHasCapability(status, requiredCap)
    ) {
      await toStream(message.s, {
        t: 'close',
        code: 4400,
        reason: `This device tunnel does not advertise the "${requiredCap}" capability`,
      })

      return
    }
    streams.set(message.s, message)
    connection.send({
      t: 'open',
      s: message.s,
      purpose: message.purpose,
      provider: message.provider,
      ...(message.instanceId ? { instanceId: message.instanceId } : {}),
    })
  }

  return (raw: string) => {
    const message = parseJson<HolderMessage>(raw)

    if (!message || hasEnded()) return
    switch (message.t) {
      case 'supersede':
        if (message.previous ? message.previous !== conn : message.conn === conn) return
        shut(TUNNEL_CLOSE_SUPERSEDED, 'Another connection took over this computer')

        return
      case 'revoke':
        shut(TUNNEL_CLOSE_REVOKED, 'This computer was disconnected from Ngertiin')

        return
      case 'revoke-actor':
        for (const [s, { actorId, teamId }] of streams)
          if (actorId === message.actorId && (message.teamId ?? teamId) === teamId) {
            streams.delete(s)
            connection.send({ t: 'close', s })
            void toStream(s, {
              t: 'close',
              code: 4003,
              reason: 'Your access to this computer was removed',
            })
          }

        return
      case 'ping':
        if (message.conn === conn) acknowledge()

        return
      case 'metrics':
        if (message.conn === conn && Number.isFinite(message.leaseMs)) {
          const leaseMs = Math.min(12_000, Math.max(0, message.leaseMs))

          connection.send({ t: 'metrics', leaseMs })
        }

        return
      case 'open':
        if (message.conn === conn) void openStream(message)

        return
      case 'data':
        // Another tunnel of this computer hears it too and must not call it lost.
        if (!message.conn || message.conn === conn) toComputer(message.s, message.d)

        return
      case 'close':
        if (streams.delete(message.s)) connection.send({ t: 'close', s: message.s })
    }
  }
}
