import type { AgentPersistedMessage } from './api/agent-types'
import type { LocalAgentSessionInfo, LocalSessionSource } from './api/app-types'
import type { SshJoinResult } from './api/device-types'
import type { SocialProvider } from './types/team'

export type OAuthFlow = { provider: string; state: string }
export type OAuthCallback = OAuthFlow & { code?: string | null; error?: string | null }
export type DesktopMode = 'client_only' | 'device_bridge' | 'full_local_runtime'
export type DesktopCliConflict = {
  detected: boolean
  cliDeviceId: string | null
  cliRunning: boolean
}
export type DesktopRuntimeStatus = {
  phase:
    | 'unavailable'
    | 'stopped'
    | 'running'
    | 'cli-conflict'
    | 'memory-pressure'
    | 'memory-measurement-unavailable'
    | 'disconnected'
    | 'failed'
  mode?: DesktopMode
  bridgeLocalFiles?: boolean
  deviceId: string | null
  cliConflict?: DesktopCliConflict | null
  cuaLeaseActive?: boolean
  stopShortcut?: string | null
  stopPending?: boolean
}
export type DesktopRuntimeCommand =
  | 'status'
  | 'start'
  | 'stop'
  | {
      action: 'status' | 'start' | 'stop' | 'set_mode' | 'panic_stop'
      mode?: DesktopMode
      bridgeLocalFiles?: boolean
      forceTakeover?: boolean
    }

export type WebsiteEntry = { name: string; loginUrl: string; id?: string; revision?: number }
export type WebsiteDevice = {
  state:
    | 'idle'
    | 'ready'
    | 'unsupported'
    | 'unavailable'
    | 'busy'
    | 'locked'
    | 'cancelled'
    | 'computer_use'
  deviceId?: string
  protectedUrl?: string | null
  saved?: boolean
}

type WorkspaceDesktopBridge = {
  platform?: 'darwin' | 'win32' | 'linux'
  browserSignIn?: (
    method: 'GET' | 'POST' | 'DELETE',
    selection?: { provider: SocialProvider } | { mfaToken: string },
  ) => Promise<Response>
  websiteHeartbeat?: boolean
  websiteCredentials?(
    options: {
      teamId: string
      userId: string
      indonesian: boolean
      entry?: WebsiteEntry
      action: 'check' | 'connect' | 'heartbeat'
    },
    signal: AbortSignal,
  ): Promise<WebsiteDevice>
  appVersion?: string
  getZoomFactor?: () => number
  onWindowFullScreenChanged?: (callback: (fullscreen: boolean) => void) => () => void
  saveCloudExport?(teamId: string, exportId: string, signal: AbortSignal): Promise<Response>
  appIcon?(this: void, icon?: string): Promise<string>
  trayScope?(teamId: string | null): Promise<void>
  requestMicrophone?(indonesian: boolean): Promise<boolean>
  notificationPermission?(this: void, ask: boolean): Promise<NotificationPermission | 'unsupported'>
  showNotification?(
    title: string,
    body: string,
    open: () => void,
    closed: () => void,
    failed: () => void,
  ): { close(): void }
  focusWindow?(): Promise<void>
  webBaseUrl?: string
  openExternal(url: string): Promise<void>
  openWorkspaceHtml?(file: { teamId: string; groupId: string; fileId: string }): Promise<void>
  linkedWorkspaceFile?(path: string, action: 'read' | 'prepare' | 'openHtml'): Promise<Response>
  selectProjectFolders?(this: void): Promise<string[]>
  workspaceServer?(action: 'read' | 'save' | 'restart', origin?: string): Promise<Response>
  projectDeviceId?(this: void): Promise<string | null>
  localSessions?: {
    (this: void, action: 'list', source: LocalSessionSource): Promise<LocalAgentSessionInfo[]>
    (this: void, action: 'attach', source: LocalSessionSource, id: string): Promise<Blob>
    (
      this: void,
      action: 'read',
      source: LocalSessionSource,
      id: string,
    ): Promise<{
      title: string
      messages: AgentPersistedMessage[]
      dropped: number
    }>
  }
  macPermissions?(
    this: void,
    action: 'status' | 'screen' | 'accessibility' | 'settings-screen' | 'settings-accessibility',
  ): Promise<{ screen: boolean; accessibility: boolean }>
  localRuntime?(this: void, action: DesktopRuntimeCommand): Promise<DesktopRuntimeStatus>
  controlStatus?(
    this: void,
    bindShortcut?: boolean,
  ): Promise<{
    shortcut: string | null
    session: 'windows' | 'wayland' | 'x11'
    ownerVerification: boolean
  }>
  panicStopCua?(this: void): Promise<void>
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

export async function openWorkspaceExternal(raw: string) {
  const url = new URL(raw)

  if (
    !['https:', 'http:', 'mailto:', 'slack:'].includes(url.protocol) ||
    url.username ||
    url.password
  ) {
    throw new Error('Refused to open a URL with a disallowed scheme.')
  }
  const desktop = workspaceDesktopBridge()

  if (desktop && url.protocol === 'https:') {
    await desktop.openExternal(url.href)
  } else {
    window.open(url.href, '_blank', 'noopener,noreferrer')
  }
}
