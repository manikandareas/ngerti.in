import type { AgentPersistedMessage } from './api/agent-types'
import type { LocalAgentSessionInfo, LocalSessionSource } from './api/app-types'
import type { SshJoinResult } from './api/device-types'

export type OAuthFlow = { provider: string; state: string }
export type OAuthCallback = OAuthFlow & { code?: string | null; error?: string | null }
export type DesktopRuntimeStatus = {
  phase:
    | 'unavailable'
    | 'stopped'
    | 'running'
    | 'memory-pressure'
    | 'memory-measurement-unavailable'
    | 'disconnected'
    | 'failed'
  deviceId: string | null
}

type WorkspaceDesktopBridge = {
  appVersion?: string
  appIcon?(this: void, icon?: string): Promise<string>
  trayScope?(teamId: string | null): Promise<void>
  focusWindow?(): Promise<void>
  webBaseUrl?: string
  openExternal(url: string): Promise<void>
  openWorkspaceHtml?(file: { teamId: string; groupId: string; fileId: string }): Promise<void>
  linkedWorkspaceFile?(path: string, action: 'read' | 'prepare' | 'openHtml'): Promise<Response>
  selectProjectFolders?(this: void): Promise<string[]>
  projectDeviceId?(this: void): Promise<string | null>
  localSessions?: {
    (this: void, action: 'list', source: LocalSessionSource): Promise<LocalAgentSessionInfo[]>
    (this: void, action: 'attach', source: LocalSessionSource, id: string): Promise<Blob>
    (this: void, action: 'read', source: LocalSessionSource, id: string): Promise<{
      title: string
      messages: AgentPersistedMessage[]
      dropped: number
    }>
  }
  localRuntime?(this: void, action: 'status' | 'start' | 'stop'): Promise<DesktopRuntimeStatus>
  localSetup?(this: void, action: Record<string, unknown>): Promise<unknown>
  sshJoin?(this: void, id: string, host: string): Promise<SshJoinResult>
  sshJoinCancel?(id: string): Promise<void>
}

export const workspaceDesktopBridge = () =>
  typeof window !== 'undefined'
    ? (window as Window & { ngertiinDesktop?: WorkspaceDesktopBridge }).ngertiinDesktop
    : undefined

export function workspaceOAuthTarget() {
  return { kind: workspaceDesktopBridge() ? 'desktop' : 'web', origin: location.origin }
}

export async function authorizeWorkspaceOAuth(
  flow: OAuthFlow,
  authorizeUrl: string,
  storageKey: string,
  signal = AbortSignal.timeout(610_000),
) {
  signal.throwIfAborted()
  const url = new URL(authorizeUrl)
  const local =
    url.protocol === 'http:' && url.hostname === '127.0.0.1' && location.hostname === '127.0.0.1'
  if ((url.protocol !== 'https:' && !local) || url.username || url.password) {
    throw new Error('The provider authorization URL is invalid.')
  }
  if (!workspaceDesktopBridge()) {
    sessionStorage.setItem(storageKey, JSON.stringify(flow))
    location.assign(url.href)
    return
  }
  const response = await fetch('/_desktop/personal-credential/authorize', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ provider: flow.provider, state: flow.state, authorizeUrl: url.href }),
    signal,
  })
  if (!response.ok) throw new Error('The account connection could not finish in the browser.')
  const received = (await response.json()) as OAuthCallback
  if (received.state !== flow.state || received.provider !== flow.provider) {
    throw new Error('The account connection did not match this request.')
  }
  signal.throwIfAborted()
  return received
}

/** Called before the workspace mounts, so the one-time result stays out of URL observers. */
export function takeWorkspaceOAuthReturn(fragment: string) {
  const prefix = `#${fragment}?`
  if (typeof window === 'undefined' || !location.hash.startsWith(prefix)) return null

  const params = new URLSearchParams(location.hash.slice(prefix.length))
  history.replaceState(history.state, '', `${location.pathname}${location.search}`)
  return params
}

