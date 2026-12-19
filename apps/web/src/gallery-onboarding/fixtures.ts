// Gallery-only data and in-memory transport. No requests reach the workspace backend.
import '../workspace-client'

import type { AgentDeviceList } from '../api'
import type {
  AccountSummary,
  AtlasTeam,
  DiscoverableTeam,
  TeamInvitation,
  UserInfo,
} from '../types'
import type { RuntimeInstance } from '../types/runtime'
import type { DesktopMode, DesktopRuntimeCommand } from '../workspace-oauth'

export const USER: UserInfo = {
  id: 'user-gallery',
  name: 'Sam Rivera',
  email: 'sam@studio.example',
  username: 'sam',
}

const DEVICE = 'gallery-mac'
const iso = (minutesAgo = 0) => new Date(Date.now() - minutesAgo * 60_000).toISOString()

export type Invites = 'none' | 'some'
export type Runtimes = 'none' | 'mixed' | 'ready'

/** What the fixtures answer with; the toolbar changes it and remounts the preview. */
export const scenario: { invites: Invites; runtimes: Runtimes } = {
  invites: 'none',
  runtimes: 'mixed',
}

export function invitations(): TeamInvitation[] {
  if (scenario.invites === 'none') return []

  return [
    {
      id: 'inv-1',
      inviterId: 'user-ana',
      teamId: 'team-acme',
      team: { id: 'team-acme', name: 'Acme Design' },
      invitedAt: iso(90),
      inviteeEmail: USER.email,
      role: 'EDITOR',
    },
    {
      id: 'inv-2',
      inviterId: 'user-joe',
      teamId: 'team-north',
      team: { id: 'team-north', name: 'Northwind Ops' },
      invitedAt: iso(60 * 26),
      inviteeEmail: USER.email,
    },
  ]
}

function discoverable(): DiscoverableTeam[] {
  if (scenario.invites === 'none') return []

  return [
    {
      id: 'team-studio',
      name: 'Studio',
      memberCount: 8,
      memberPreviews: [
        { name: 'Ana', avatarURL: '' },
        { name: 'Joe', avatarURL: '' },
      ],
    },
  ]
}

let mode: DesktopMode = 'client_only'
let hostRunning = false
let codexConnected = false
let cloudLabel = ''

export function resetComputers(keepMode = false) {
  if (!keepMode) mode = 'client_only'
  hostRunning = mode !== 'client_only'
  codexConnected = false
  cloudLabel = ''
}

function runtime(provider: 'claude-code' | 'codex', signedIn: boolean): RuntimeInstance {
  return {
    id: `rt-${provider}`,
    provider,
    label: provider === 'codex' ? 'Code review' : 'Writing assistant',
    status: 'active',
    kind: 'local',
    local: {
      ownerUserId: USER.id,
      deviceId: DEVICE,
      deviceLabel: 'Sam’s MacBook Pro',
      online: hostRunning,
      signedIn,
    },
    createdAt: iso(5),
  }
}

function runtimes(): RuntimeInstance[] {
  const items =
    scenario.runtimes === 'none'
      ? []
      : [
          runtime('claude-code', true),
          runtime('codex', codexConnected || scenario.runtimes === 'ready'),
        ]

  if (cloudLabel) {
    items.push({
      ...runtime('codex', false),
      id: 'gallery-cloud-codex',
      local: {
        ownerUserId: USER.id,
        deviceId: 'gallery-cloud',
        deviceLabel: cloudLabel,
        online: true,
        signedIn: false,
        box: { provider: 'instabox' },
      },
    })
  }

  return items
}

const wait = <T>(value: T, ms = 900) => new Promise<T>((done) => setTimeout(() => done(value), ms))

export const NEW_TEAM = 'team-new'
/**
 * Called when onboarding looks up a joined team's runtimes: no runtime is ready
 * on this computer, so it goes on to its own runtimes step.
 */
export const joinedTeamRuntimes: { current: (() => void) | null } = { current: null }

export const createWorkspace = (name: string): Promise<AtlasTeam> =>
  wait({ id: NEW_TEAM, name, isOwner: true, role: 'ADMINISTRATOR' }, 1400)
export const acceptInvitation = (id: string) =>
  wait(invitations().find((item) => item.id === id)?.teamId ?? 'team-acme')
export const joinTeam = (_id: string) => wait(undefined)
export const rejectInvitation = (_id: string) => wait(undefined, 500)

const methods: Record<string, (...args: never[]) => unknown> = {
  authSocialProviders: () =>
    wait(
      [
        { provider: 'google', name: 'Google' },
        { provider: 'apple', name: 'Apple' },
      ],
      200,
    ),
  authEmailRequestCode: () => wait(undefined, 700),
  authEmailVerifyCode: () => wait(USER, 900),
  authMfaVerify: () => wait(USER, 900),
  authMfaVerifyPasskey: () => wait(USER, 900),
  authLogin: () => wait(USER, 900),
  authCancel: () => Promise.resolve(),
  atlasGetApiUrl: () => wait('', 100),
  atlasListDiscoverableTeams: () => wait(discoverable(), 300),
  atlasListRuntimeInstances: (teamId: string) => {
    if (teamId !== NEW_TEAM) joinedTeamRuntimes.current?.()

    return wait(runtimes(), 300)
  },
  changelogGetState: () => Promise.resolve({ kind: 'unavailable' }),
  updaterGetState: () => Promise.resolve({ kind: 'idle' }),
  atlasListTeamMembers: () => Promise.resolve([]),
  instaboxAccounts: () => Promise.resolve([]),
  atlasGetRuntimeInstanceStatus: () => Promise.resolve({ online: true }),
  atlasStartRuntimeLogin: () => Promise.resolve({ state: 'starting', attemptId: 'preview' }),
  atlasCancelRuntimeLogin: () => Promise.resolve(),
  atlasGetRuntimeLogin: (_team: string, id: string) => {
    if (id === 'rt-codex') codexConnected = true

    return Promise.resolve({ state: 'connected', attemptId: 'preview' })
  },
  boxJoinToken: () =>
    Promise.resolve({
      token: 'preview',
      apiUrl: 'https://gallery.invalid',
      expiresAt: iso(-10),
    }),
  boxUsage: () =>
    Promise.resolve({
      limitVcpus: null,
      subscribed: false,
      usedVcpus: 0,
      boxVcpus: 2,
      sizes: [
        { vcpus: 2, memMiB: 4096 },
        { vcpus: 4, memMiB: 8192 },
      ],
      billingUrl: null,
    }),
  boxCreate: (label: string) => {
    cloudLabel = label

    return Promise.resolve({ deviceId: 'gallery-cloud' })
  },
  boxListDevices: () =>
    wait<AgentDeviceList>(
      {
        devices: cloudLabel
          ? [{ deviceId: 'gallery-cloud', label: cloudLabel, platform: 'linux', online: true }]
          : [],
        boxAvailable: true,
        canCreateBox: true,
      },
      300,
    ),
  appSetNativeTheme: () => Promise.resolve(),
}

// Server edits are local to this gallery tab. No real connection or restart occurs.
let serverOrigin = 'https://app.ngertiin.com'

/** The Tauri bridge, as far as onboarding reads it: this Mac and its running runtime host. */
const desktopBridge = {
  projectDeviceId: () => Promise.resolve(DEVICE),
  localRuntime: (command: DesktopRuntimeCommand) => {
    if (command === 'start' || command === 'stop') hostRunning = command === 'start'

    if (typeof command === 'object' && command.action === 'set_mode' && command.mode) {
      mode = command.mode
      hostRunning = mode !== 'client_only'
    }

    return Promise.resolve({ mode, phase: hostRunning ? 'running' : 'stopped', deviceId: DEVICE })
  },
  workspaceServer: (action: 'read' | 'save' | 'restart', origin?: string) => {
    if (action === 'save' && origin) serverOrigin = origin

    return Promise.resolve(Response.json({ origin: serverOrigin, changed: false }))
  },
  openExternal: (url: string) => {
    window.open(url, '_blank')

    return Promise.resolve()
  },
}

/** Other accounts signed in on this computer, for the sign-in screen's list. */
export const SAVED_ACCOUNTS: AccountSummary[] = [
  {
    key: 'user-ana@app.ngertiin.com',
    api: 'https://app.ngertiin.com',
    userInfo: { id: 'user-ana', name: 'Ana Pratama', email: 'ana@studio.example', username: 'ana' },
    active: false,
  },
]

export function setDesktopBridge(desktop: boolean) {
  const host = window as Window & { ngertiinDesktop?: unknown }

  if (desktop) host.ngertiinDesktop = desktopBridge
  else delete host.ngertiinDesktop
}

export function installFixtures() {
  window.api = new Proxy(window.api, {
    get(target, key, receiver) {
      if (typeof key !== 'string') return Reflect.get(target, key, receiver)
      if (Object.hasOwn(methods, key)) return methods[key]
      if (key.startsWith('on')) return () => () => {}

      // Keep everything else local; the warning names what a screen still needs.
      return () => {
        console.warn(`[onboarding gallery] ${key} has no fixture`)

        return Promise.reject(new Error(`Gallery: ${key} has no fixture`))
      }
    },
  })
}
