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
import { workspaceDesktopBridge } from './workspace-oauth'
import {
  onWorkspacePersonalCredential,
  openWorkspaceExternal,
  startWorkspacePersonalCredential,
} from './workspace-personal-credential'
import { workspacePosthog } from './workspace-posthog'
import { workspaceProviders } from './workspace-providers'
import { closeWorkspaceRequests, request, workspaceError, workspaceFetch } from './workspace-request'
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

import type { UserInfo } from './types/team'

const done = async () => {}
const unsubscribe = () => {}
const sessionChangedKey = 'ngertiin.workspace.session-change'

export const usesWorkspaceClient = typeof window !== 'undefined' && !window.api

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

async function finishMfa(mfaToken: string, answer: { code: string } | { passkey: unknown }) {
  const user = await request<UserInfo>('/auth/mfa/verify', 'POST', { mfaToken, ...answer })

  workspaceSessionChanged()

  return user
}

if (usesWorkspaceClient) {
  const desktopAppIcon = workspaceDesktopBridge()?.appIcon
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
      await workspaceDesktopBridge()?.sshJoinCancel?.(id).catch(() => {})
    },
    agentFollowChanges: followWorkspaceAgentChanges,
    onAgentChanges: onWorkspaceAgentChanges,
    agentStart: startWorkspaceTurn,
    agentAbort: abortWorkspaceTurn,
    agentReportFailure: reportWorkspaceTurnFailure,
    onAgentEvent: onWorkspaceTurn,
    appOpenExternal: openWorkspaceExternal,
    atlasStartPersonalCredential: startWorkspacePersonalCredential,
    onPersonalCredentialDeepLink: onWorkspacePersonalCredential,
    appSetLocale: done,
    appGetVersion: async () => workspaceDesktopBridge()?.appVersion ?? '',
    ...(desktopAppIcon ? {
      appGetAppIcon: () => desktopAppIcon(),
      appSetAppIcon: async (icon: string) => { await desktopAppIcon(icon) },
    } : {}),
    appSetNativeTheme: done,
    getZoomFactor: () => 1,
    notifyZoom: unsubscribe,
    suspendAppShortcuts: unsubscribe,
    setSessionShortcutsActive: unsubscribe,
    ...(workspaceDesktopBridge() ? workspaceDesktopShortcuts(window, isMac) : {}),
    reportWindowSurface: unsubscribe,
    takeWindowSurface: async () => null,
    takeWindowPage: async () => null,
    openPageWindow: (url: string) => {
      const page = isAppWebUrl(url)

      if (!page || page.username || page.password) return
      window.open(page.href, '_blank', 'noopener,noreferrer')
    },
    podExecCloseTabScope: done,
    apiUrlSync: () => location.origin,
    atlasGetApiUrl: async () => location.origin,
    sendUsageData: () => false,
    sendDiagnostics: () => false,
    claimFirstLaunchIntro: async () => false,
    analyticsIdentify: done,
    analyticsSetTeam: done,
    authStatus: async () => {
      const user = await request<UserInfo>('/auth/me')

      resumeWorkspaceLocalSetup()

      return { loggedIn: true as const, user }
    },
    authListAccounts: async () => {
      const response = await workspaceFetch('/auth/accounts', 'GET', undefined, AbortSignal.timeout(30_000))

      if (!response.ok && response.status !== 404) throw await workspaceError(response)
      const accounts: { userInfo: UserInfo; active: boolean }[] =
        response.status === 404
          ? [{ userInfo: await request<UserInfo>('/auth/me'), active: true }]
          : await response.json()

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
    authSocialProviders: async () => [],
    authCancel: done,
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
    get(target, name, receiver) {
      if (Reflect.has(target, name)) return Reflect.get(target, name, receiver)
      if (typeof name !== 'string') return
      if (name.startsWith('on')) return () => unsubscribe

      return () => Promise.reject(new Error(`Workspace client does not support ${name} yet.`))
    },
  }) as unknown as Window['api']
}
