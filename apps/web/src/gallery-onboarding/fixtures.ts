import { buildAtlasError } from '../../host/atlas/error'
import { newChatChoiceKey, saveNewChatChoice } from '../components/agent/panel/newChatChoice'
import { introSettings, mac, pi, teamId, teamKey, user as USER } from '../gallery-runtime/samples'
import { mockTransport, noop, workspaceMethods } from '../gallery-runtime/transport'
import { chatAccounts } from '../lib/providerPresentation'
import { firstAvatar } from '../views/onboarding/setup/firstAvatar'

import { computers } from './computers'

import type { Settings } from './settings'
import type { FirstBotSetup, ProactiveSettings } from '../api/proactive'
import type { AccountSummary, AtlasTeam, DiscoverableTeam, TeamInvitation } from '../types'
import type { DesktopMode } from '../workspace-oauth'

const iso = (minutesAgo = 0) => new Date(Date.now() - minutesAgo * 60_000).toISOString()
const wait = <T>(value: T, ms = 450) => new Promise<T>((done) => setTimeout(() => done(value), ms))

export function invitations(scenario: Settings): TeamInvitation[] {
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

function discoverable(scenario: Settings): DiscoverableTeam[] {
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

/** Other accounts signed in on this computer, for the sign-in screen's list. */
export const SAVED_ACCOUNTS: AccountSummary[] = [
  {
    key: `${USER.id}@app.ngertiin.com`,
    api: 'https://app.ngertiin.com',
    userInfo: USER,
    active: false,
  },
]

export const taskTeam = `${teamId}-onboarding-task`

export function install(settings: Settings, checkAccess: () => void, previousMode?: DesktopMode) {
  const devices = computers(settings, checkAccess, previousMode)
  // A jump opens a fresh example even after another sample picked an account.
  const options = chatAccounts(devices.instances(), 'workspace')

  saveNewChatChoice(
    newChatChoiceKey(taskTeam, USER.id),
    { runtimeId: options.length === 1 ? options[0].id : '' },
    () => ({ getItem: () => null, setItem: noop }),
  )

  const invites = invitations(settings)
  const desktop = settings.mode === 'desktop'
  let origin = 'https://app.ngertiin.com'
  const host = window as Window & { ngertiinDesktop?: unknown }

  if (desktop)
    host.ngertiinDesktop = {
      projectDeviceId: () => Promise.resolve(mac.deviceId),
      localRuntime: devices.localRuntime,
      workspaceServer: (action: string, value?: string) => {
        if (action === 'save' && value) origin = value

        return Promise.resolve(Response.json({ origin, changed: false }))
      },
      openExternal: () => Promise.resolve(),
    }
  else delete host.ngertiinDesktop
  document.documentElement.classList.toggle('web-shell', !desktop)
  document.documentElement.classList.toggle('platform-darwin', desktop)

  const bot: FirstBotSetup = { name: 'Mochi', avatar: firstAvatar({ ears: 0, color: 0 }) }
  let workspace = settings.journey === 'invited' ? 'Acme Design' : 'Studio'
  const first = settings.step === 'app' ? devices.instances().at(0) : undefined
  let runtimeId = first?.id
  let connection = first === pi ? teamKey.connectionId : undefined
  const proactive = (): ProactiveSettings => ({
    ...introSettings,
    chiefBotId: 'bot',
    dmChannelId: 'dm',
    chiefName: bot.name,
    ...(settings.journey === 'recovery' && {
      setupRuntimeId: pi.id,
      setupConnectionId: teamKey.connectionId,
    }),
  })

  function introduce(id?: string, key?: string, profile?: FirstBotSetup) {
    if (profile) Object.assign(bot, profile)
    runtimeId = id
    connection = key
  }

  async function verify() {
    await wait(null)
    if (settings.journey === 'mfa')
      throw buildAtlasError('Authenticator required', 'mfa_required', { mfaToken: 'preview' })

    return USER
  }

  mockTransport(
    {
      ...workspaceMethods('normal', noop),
      ...devices.methods,
      authSocialProviders: () => [
        { provider: 'google', name: 'Google' },
        { provider: 'apple', name: 'Apple' },
      ],
      authEmailRequestCode: () => wait(undefined),
      authEmailVerifyCode: verify,
      authMfaVerify: () => wait(USER),
      authMfaVerifyPasskey: () => wait(USER),
      authLogin: verify,
      authCancel: noop,
      atlasGetApiUrl: () => '',
      atlasListDiscoverableTeams: () => wait(discoverable(settings), 150),
      changelogGetState: () => ({ kind: 'unavailable' }),
      updaterGetState: () => ({ kind: 'idle' }),
      agentListConversations: () => ({
        conversations: [
          {
            sessionId: 'bot',
            title: bot.name,
            avatar: bot.avatar,
            isOwner: true,
            lastActiveAt: new Date().toISOString(),
          },
        ],
      }),
      appSetNativeTheme: noop,
    },
    'normal',
    proactive,
    introduce,
  )

  return {
    settings,
    bot,
    invites,
    proactive,
    introduce,
    dispose: () => devices.dispose(),
    desktopMode: devices.desktopMode,
    workspace: () => workspace,
    active: () => devices.instances().find((item) => item.id === runtimeId),
    connection: () => connection,
    create: async (name: string): Promise<AtlasTeam> => {
      workspace = name

      return wait({ id: teamId, name, isOwner: true, role: 'ADMINISTRATOR' }, 900)
    },
    accept: (id: string) => wait(invites.find((item) => item.id === id)?.teamId ?? 'team-acme'),
    join: () => wait(undefined),
    reject: () => wait(undefined),
    enter(id: string | null) {
      const team =
        invites.find((item) => item.teamId === id)?.team ??
        discoverable(settings).find((item) => item.id === id)

      if (team) workspace = team.name
    },
  }
}

export type PreviewSession = ReturnType<typeof install>
