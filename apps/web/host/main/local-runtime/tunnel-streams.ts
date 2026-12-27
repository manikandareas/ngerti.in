import type { LocalAgentProvider } from './agent-cli.ts'
import type {
  LocalRuntimeTunnelStatus,
  StreamPurpose,
  TunnelMode,
  TunnelPurpose,
} from './tunnel-protocol.ts'
import type { DeviceMetrics } from '../../../src/api/device-types.ts'

export type SocketEvent = { data?: unknown; code?: number }
export type SocketLike = {
  readonly readyState: number
  send(data: string): void
  close(code?: number, reason?: string): void
  terminate?(): void
  addEventListener(type: string, listener: (event: SocketEvent) => void): void
}
export type TunnelClientDeps = {
  /** Execution mode advertised in status frames (`bridge` or `full_runtime`). */
  mode?: TunnelMode
  /** Opens the backend tunnel as the signed-in user; `reclaim` only takes a free computer. */
  connectBackend: (reclaim: boolean) => SocketLike
  /** Opens one ACP WebSocket to that agent's loopback openab with the key for `purpose`. */
  connectRuntime: (
    purpose: TunnelPurpose,
    provider: LocalAgentProvider,
    instanceId?: string,
  ) => SocketLike | null
  instances?: (request: unknown) => Promise<unknown>
  connectFile?: (instanceId?: string) => SocketLike | null
  connectAttachments?: (instanceId?: string) => SocketLike | null
  connectTerminal?: () => SocketLike
  projectProtocol?: 'windows-v1'
  connectExec?: () => SocketLike
  connectUpload?: () => SocketLike
  connectDownload?: () => SocketLike
  /** Native hosts refuse new calls when the OS control path is unavailable. */
  nativeCua?: () => boolean
  connectCua?: () => SocketLike | null
  browserDownload?: boolean
  connectBrowser?: () => SocketLike
  /** A phone watching one of a conversation's dock browser tabs (`browser-view.ts`). */
  connectBrowserView?: () => SocketLike
  connectProjectBrowser?: () => SocketLike
  connectVnc?: () => SocketLike
  activity?: {
    open(id: string, purpose: string): void
    data(id: string, raw: string, incoming: boolean): void
    close(id: string): void
    clear(): void
  }
  sampleMetrics?: () => Promise<DeviceMetrics | null>
  status: () => LocalRuntimeTunnelStatus
  /**
   * `connected` is exactly whether Ngertiin holds this computer's tunnel right now; `revoked`, that
   * the backend disconnected this computer and it stopped dialing.
   */
  onChange?: (connected: boolean, superseded: boolean, revoked?: boolean) => void
  /** The backend revoked this computer's credential; the tunnel stays down. */
  onRevoked?: () => void
}

/** Local tools stay separate from an agent's transport and control connection. */
export function connectLocalStream(
  deps: TunnelClientDeps,
  purpose: Exclude<StreamPurpose, 'transport' | 'control' | 'instances'>,
  instanceId?: string,
) {
  const connectors = {
    terminal: deps.connectTerminal,
    file: deps.connectFile,
    attachments: deps.connectAttachments,
    exec: deps.connectExec,
    upload: deps.connectUpload,
    download: deps.connectDownload,
    cua: deps.connectCua,
    browser: deps.connectBrowser,
    browserView: deps.connectBrowserView,
    projectBrowser: deps.connectProjectBrowser,
    vnc: deps.connectVnc,
  }

  return connectors[purpose]?.(instanceId)
}

/**
 * `reconnecting` is every drop the tunnel redials by itself; `superseded` waits for the other app
 * on this computer to let go; `revoked` was disconnected from Ngertiin and does not dial again.
 */
export type LocalConnection = 'online' | 'reconnecting' | 'superseded' | 'revoked'

export function connectionOf(
  online: boolean,
  superseded: boolean,
  revoked: boolean,
): LocalConnection {
  if (online) return 'online'
  if (revoked) return 'revoked'

  return superseded ? 'superseded' : 'reconnecting'
}
