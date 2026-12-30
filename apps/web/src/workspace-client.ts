import { writeLocalStorage } from './app/localStorage'
import { isMac } from './lib/platform'
import { isAppWebUrl } from './lib/webBaseUrl'
import { workspaceAccountSettings } from './workspace-account-settings'
import { workspaceAgent } from './workspace-agent'
import { clearWorkspaceAttachments, workspaceAttachments } from './workspace-attachments'
import { clearWorkspaceAuditDownloads, workspaceAudit } from './workspace-audit'
import { workspaceBotImport } from './workspace-bot-import'
import { workspaceConnectors } from './workspace-connectors'
import {
  followWorkspaceAgentChanges,
  onWorkspaceAgentChanges,
  stopWorkspaceAgentChanges,
} from './workspace-events'
import { workspaceGithub } from './workspace-github'
import { workspaceKnowledge } from './workspace-knowledge'
import { workspaceLocalSessions } from './workspace-local-sessions'
import { resumeWorkspaceLocalSetup, workspaceLocalSetup } from './workspace-local-setup'
import { clearWorkspaceLocalSkills, workspaceLocalSkills } from './workspace-local-skills'
import { workspaceMachines } from './workspace-machines'
import { workspaceMessaging } from './workspace-messaging'
import { workspaceMonitoring } from './workspace-monitoring'
import { closeWorkspaceNotifications, workspaceNotifications } from './workspace-notifications'
import { openWorkspaceExternal, workspaceDesktopBridge } from './workspace-oauth'
import { workspacePosthog } from './workspace-posthog'
import { workspaceProviders } from './workspace-providers'
import {
  closeWorkspaceRequests,
  request,
  workspaceError,
  workspaceFetch,
} from './workspace-request'
import { workspaceRuntimeFiles } from './workspace-runtime-files'
import { closeWorkspaceRuntimeStreams, workspaceRuntimeStreams } from './workspace-runtime-streams'
import { workspaceDesktopShortcuts } from './workspace-shortcuts'
import { workspaceTeam } from './workspace-team'
import { clearWorkspaceTeamMigration, workspaceTeamMigration } from './workspace-team-migration'
import { workspaceTeamTools } from './workspace-team-tools'
import {
  abortWorkspaceTurn,
  onWorkspaceTurn,
  reportWorkspaceTurnFailure,
  startWorkspaceTurn,
  stopWorkspaceTurnReaders,
} from './workspace-turn'
import { voiceTranscribe } from './workspace-voice'

import type { SocialOption } from './types/app-misc'
import type { SocialProvider, UserInfo } from './types/team'

// Browser clients have no native window controls or host subscriptions.
const done = () => Promise.resolve()
const unsubscribe = () => {
  // No listener was registered.
}
const sessionChangedKey = 'ngertiin.workspace.session-change'

// The host bridge is only guaranteed after this module initializes.
function needsClient(host: { api?: Window['api'] }) {
  return !host.api
}

export const usesWorkspaceClient = typeof window !== 'undefined' && needsClient(window)

function closeWorkspaceDocument() {
  closeWorkspaceRequests()
  closeWorkspaceNotifications()
  stopWorkspaceAgentChanges()
  stopWorkspaceTurnReaders()
  closeWorkspaceRuntimeStreams()
  clearWorkspaceAttachments()
  clearWorkspaceAuditDownloads()
  clearWorkspaceTeamMigration()
  clearWorkspaceLocalSkills()
}

export function reloadWorkspaceSession() {
  closeWorkspaceDocument()
  window.location.reload()
}

function workspaceSessionChanged() {
  writeLocalStorage(sessionChangedKey, crypto.randomUUID())
  reloadWorkspaceSession()
}

type StoredAccount = { userInfo: UserInfo; active: boolean }

function isStoredAccount(item: unknown): item is StoredAccount {
  if (!item || typeof item !== 'object' || !('userInfo' in item) || !('active' in item))
    return false
  const user = item.userInfo

  return (
    typeof item.active === 'boolean' &&
    user !== null &&
    typeof user === 'object' &&
    'id' in user &&
    typeof user.id === 'string'
  )
}

function accountList(data: unknown): StoredAccount[] {
  if (!Array.isArray(data) || !data.every(isStoredAccount))
    throw new Error('Invalid workspace account list')

  return data
}

async function finishMfa(mfaToken: string, answer: { code: string } | { passkey: unknown }) {
  const user = await request<UserInfo>('/auth/mfa/verify', 'POST', { mfaToken, ...answer })

  workspaceSessionChanged()

  return user
}

if (usesWorkspaceClient) {
  const desktopAppIcon = workspaceDesktopBridge()?.appIcon
  const browserSignIn = workspaceDesktopBridge()?.browserSignIn
  const client = {
    ...workspaceAccountSettings,
    ...workspaceAgent,
    ...workspaceAttachments,
    ...(workspaceDesktopBridge()?.localSessions ? workspaceLocalSessions : {}),
    ...workspaceAudit,
    ...workspaceBotImport,
    ...workspaceConnectors,
    ...workspaceGithub,
    ...workspaceKnowledge,
    ...workspaceLocalSkills,
    ...(workspaceDesktopBridge()?.localSetup ? workspaceLocalSetup : {}),
    ...workspaceMachines,
    ...workspaceMessaging,
    ...workspaceMonitoring,
    ...workspaceNotifications,
    ...workspacePosthog,
    ...workspaceProviders,
    ...workspaceRuntimeFiles,
    ...workspaceRuntimeStreams,
    ...workspaceTeam,
    ...workspaceTeamMigration,
    ...workspaceTeamTools,
    voiceTranscribe,
    sshJoin: (id: string, host: string) =>
      workspaceDesktopBridge()?.sshJoin?.(id, host) ??
      Promise.resolve({ ok: false as const, problem: 'no-ssh' as const }),
    sshJoinCancel: async (id: string) => {
      await workspaceDesktopBridge()?.sshJoinCancel?.(id).catch(unsubscribe)
    },
    agentFollowChanges: followWorkspaceAgentChanges,
    onAgentChanges: onWorkspaceAgentChanges,
    agentStart: startWorkspaceTurn,
    agentAbort: abortWorkspaceTurn,
    agentReportFailure: reportWorkspaceTurnFailure,
    onAgentEvent: onWorkspaceTurn,
    appOpenExternal: openWorkspaceExternal,
    appSetLocale: done,
    appGetVersion: () => Promise.resolve(workspaceDesktopBridge()?.appVersion ?? ''),
    ...(desktopAppIcon
      ? {
          appGetAppIcon: () => desktopAppIcon(),
          appSetAppIcon: async (icon: string) => {
            await desktopAppIcon(icon)
          },
        }
      : {}),
    appSetNativeTheme: done,
    getZoomFactor: () => workspaceDesktopBridge()?.getZoomFactor?.() ?? 1,
    onWindowFullScreenChanged: (callback) =>
      workspaceDesktopBridge()?.onWindowFullScreenChanged?.(callback) ?? unsubscribe,
    notifyZoom: unsubscribe,
    suspendAppShortcuts: unsubscribe,
    setSessionShortcutsActive: unsubscribe,
    ...(workspaceDesktopBridge() ? workspaceDesktopShortcuts(window, isMac) : {}),
    reportWindowSurface: unsubscribe,
    takeWindowSurface: () => Promise.resolve(null),
    takeWindowPage: () => Promise.resolve(null),
    openPageWindow: (url: string) => {
      const page = isAppWebUrl(url)

      if (!page || page.username || page.password) return
      window.open(page.href, '_blank', 'noopener,noreferrer')
    },
    podExecCloseTabScope: done,
    apiUrlSync: () => location.origin,
    atlasGetApiUrl: () => Promise.resolve(location.origin),
    sendUsageData: () => false,
    sendDiagnostics: () => false,
    claimFirstLaunchIntro: () => Promise.resolve(false),
    analyticsIdentify: done,
    analyticsSetTeam: done,
    authStatus: async () => {
      const user = await request<UserInfo>('/auth/me')

      resumeWorkspaceLocalSetup()

      return { loggedIn: true as const, user }
    },
    authListAccounts: async () => {
      const response = await workspaceFetch(
        '/auth/accounts',
        'GET',
        undefined,
        AbortSignal.timeout(30_000),
      )

      if (!response.ok && response.status !== 404) throw await workspaceError(response)
      const accounts =
        response.status === 404
          ? [{ userInfo: await request<UserInfo>('/auth/me'), active: true }]
          : accountList(await response.json())

      return accounts.map((account) => ({
        ...account,
        key: `${account.userInfo.id}@${location.origin}`,
        api: location.origin,
      }))
    },
    authSwitchAccount: async (key) => {
      const [id, api] = key.split('@')

      if (!id || api !== location.origin) return 'signInAgain'
      const outcome = await request<'switched' | 'signInAgain'>(
        `/auth/accounts/${encodeURIComponent(id)}`,
        'POST',
      )

      if (outcome === 'switched') workspaceSessionChanged()

      return outcome
    },
    authSignOutAccount: async (key) => {
      const [id, api] = key.split('@')

      if (!id || api !== location.origin) return
      await request(`/auth/accounts/${encodeURIComponent(id)}`, 'DELETE')
      workspaceSessionChanged()
    },
    authSignOutAllAccounts: async () => {
      await request('/auth/accounts', 'DELETE')
      workspaceSessionChanged()
    },
    authSocialProviders: async (): Promise<SocialOption[]> => {
      if (!browserSignIn) return []
      const reply = await browserSignIn('GET')

      if (!reply.ok) throw await workspaceError(reply)

      return reply.json()
    },
    authLogin: async (provider: SocialProvider) => {
      if (!browserSignIn) throw new Error('Browser sign-in requires a newer desktop app.')
      const reply = await browserSignIn('POST', { provider })

      if (!reply.ok) throw await workspaceError(reply)
      const user: UserInfo = await reply.json()

      workspaceSessionChanged()

      return user
    },
    authCancel: async () => {
      await browserSignIn?.('DELETE').catch(unsubscribe)
    },
    authEmailRequestCode: async (email) => {
      await request('/auth/email/request-code', 'POST', { email })
    },
    authEmailVerifyCode: async (email, code) => {
      const user = await request<UserInfo>('/auth/email/verify-code', 'POST', { email, code })

      workspaceSessionChanged()

      return user
    },
    authMfaVerify: (mfaToken, code) => finishMfa(mfaToken, { code }),
    authMfaVerifyPasskey: async (mfaToken) => {
      if (browserSignIn) {
        const reply = await browserSignIn('POST', { mfaToken })

        if (!reply.ok) throw await workspaceError(reply)
        const user: UserInfo = await reply.json()

        workspaceSessionChanged()

        return user
      }
      if (
        typeof PublicKeyCredential === 'undefined' ||
        typeof PublicKeyCredential.parseRequestOptionsFromJSON !== 'function' ||
        typeof PublicKeyCredential.prototype.toJSON !== 'function'
      )
        throw new Error('Passkeys are unavailable here. Use an authenticator or recovery code.')

      const options = await request<PublicKeyCredentialRequestOptionsJSON>(
        '/auth/mfa/verify/options',
        'POST',
        { mfaToken },
      )
      const publicKey = PublicKeyCredential.parseRequestOptionsFromJSON(options)
      const credential = await navigator.credentials.get({ publicKey })

      if (!(credential instanceof PublicKeyCredential))
        throw new Error('Passkey sign-in was cancelled.')

      return finishMfa(mfaToken, { passkey: credential.toJSON() })
    },
    authLogout: async () => {
      await request('/auth/sessions/current', 'DELETE')
      workspaceSessionChanged()
    },
  } satisfies Partial<Window['api']>

  window.addEventListener('storage', (event) => {
    if (event.key === sessionChangedKey) reloadWorkspaceSession()
  })
  window.addEventListener('pagehide', closeWorkspaceDocument)
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) reloadWorkspaceSession()
  })

  window.api = new Proxy(client, {
    get(target, name, receiver): unknown {
      if (Reflect.has(target, name)) return Reflect.get(target, name, receiver)
      if (typeof name !== 'string') return
      if (name.startsWith('on')) return () => unsubscribe

      return () => Promise.reject(new Error(`Workspace client does not support ${name} yet.`))
    },
  }) as unknown as Window['api']
}
