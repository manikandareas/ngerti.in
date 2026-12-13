import { workspaceErrorReason } from './workspace-error-reason.ts'
import { connectorCallbackError } from '../host/connector-oauth-callback.ts'

import {
  authorizeWorkspaceOAuth,
  takeWorkspaceOAuthReturn,
  workspaceOAuthTarget,
} from './workspace-oauth.ts'
import { request, withQuery } from './workspace-request.ts'

import type { OAuthCallback } from './workspace-oauth'
import type { GithubInstallation } from './types/onprem-git'

const storageKey = 'ngertiin.team-connector'
const browserReturn = takeWorkspaceOAuthReturn('team-connector')
const pending = new Map<string, AbortController>()
const providers = {
  linear: { collection: 'linear-workspaces', label: 'Linear' },
  asana: { collection: 'asana-accounts', label: 'Asana' },
  jira: { collection: 'jira-sites', label: 'Jira' },
  sentry: { collection: 'sentry-accounts', label: 'Sentry' },
  gitlab: { collection: 'gitlab-bindings', label: 'GitLab' },
  plaud: { collection: 'plaud-accounts', label: 'Plaud' },
  trello: { collection: 'trello-integrations', label: 'Trello' },
  slack: { collection: 'slack-installations', label: 'Slack' },
  discord: { collection: 'discord-installations', label: 'Discord' },
  posthog: { collection: 'posthog-integrations', label: 'PostHog' },
}

type TeamOAuthProvider = keyof typeof providers

export function teamOAuthBindingsPath(provider: TeamOAuthProvider, teamId: string) {
  return `/teams/${encodeURIComponent(teamId)}/${providers[provider].collection}`
}

function cancelPath(provider: TeamOAuthProvider, teamId: string, state: string) {
  return `${teamOAuthBindingsPath(provider, teamId)}/${provider === 'discord' ? 'oauth' : 'start-oauth'}/${encodeURIComponent(state)}`
}

async function complete(provider: TeamOAuthProvider, teamId: string, result: OAuthCallback) {
  if (result.error || !result.code) {
    throw connectorCallbackError(
      providers[provider].label,
      new URLSearchParams({ error: result.error || 'missing_code' }),
    )
  }
  const binding = await request<Record<string, string>>(
    `/teams/${encodeURIComponent(teamId)}/connector-oauth/${encodeURIComponent(result.state)}/complete`,
    'POST',
    { code: result.code },
  )

  if (binding.error) throw connectorCallbackError(providers[provider].label, new URLSearchParams(binding))

  return {
    bindingId: binding.binding_id,
    teamId: binding.team_id,
    workspaceName: binding.workspace_name ?? binding.slack_team_name ?? binding.guild_name ?? '',
    siteName: binding.site_name ?? '',
    accountName: binding.account_name ?? '',
    hostUrl: binding.host_url ?? '',
    username: binding.username ?? '',
  }
}

export async function startWorkspaceTeamOAuth(
  provider: TeamOAuthProvider,
  teamId: string,
  body?: Record<string, unknown>,
  operation: 'start-oauth' | 'start-link' = 'start-oauth',
) {
  const key = `${provider}:${teamId}`
  const startPath = `${teamOAuthBindingsPath(provider, teamId)}/${operation}`

  pending.get(key)?.abort()
  const attempt = new AbortController()
  const signal = AbortSignal.any([attempt.signal, AbortSignal.timeout(610_000)])

  pending.set(key, attempt)
  let state: string | undefined

  try {
    const started = await request<{ authorizeUrl: string; state: string }>(startPath, 'POST', {
      ...body,
      workspaceReturn: workspaceOAuthTarget(),
    })

    state = started.state
    const flow = { provider, state, teamId }
    const callback = await authorizeWorkspaceOAuth(flow, started.authorizeUrl, storageKey, signal)

    if (callback) return await complete(provider, teamId, callback)

    // Web completes after navigation, in the returned workspace.
    signal.throwIfAborted()

    return await new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(workspaceErrorReason(signal.reason, true)), { once: true })
    })
  } catch (error) {
    if (state) await request(cancelPath(provider, teamId, state), 'DELETE').catch(() => {})
    throw error
  } finally {
    if (pending.get(key) === attempt) pending.delete(key)
  }
}

export async function cancelWorkspaceTeamOAuth(provider: TeamOAuthProvider, teamId: string) {
  pending.get(`${provider}:${teamId}`)?.abort()
}

async function completeGithubInstall(teamId: string, result: OAuthCallback) {
  const id = result.code

  if (result.error || !id || !/^\d+$/u.test(id) || !Number.isSafeInteger(Number(id)) || Number(id) <= 0) {
    throw connectorCallbackError(
      'GitHub',
      new URLSearchParams({ error: result.error || 'missing_code' }),
    )
  }

  // The upstream confirmation route returns only an installation already bound by GitHub.
  return request<GithubInstallation>(`/teams/${encodeURIComponent(teamId)}/github-installations`, 'POST', {
    installationId: Number(id),
  })
}

export async function startWorkspaceGithubInstall(teamId: string) {
  const state = Array.from(crypto.getRandomValues(new Uint8Array(24)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
  const target = workspaceOAuthTarget()
  const signal = AbortSignal.timeout(610_000)
  const { url } = await request<{ url: string }>(
    withQuery(`/teams/${encodeURIComponent(teamId)}/github-installations/install-url`, {
      state,
      returnKind: target.kind,
      returnOrigin: target.origin,
    }),
  )
  const flow = { provider: 'github', state, teamId }
  const callback = await authorizeWorkspaceOAuth(flow, url, storageKey, signal)

  if (callback) return completeGithubInstall(teamId, callback)
  signal.throwIfAborted()

  return await new Promise<never>((_, reject) =>
    signal.addEventListener('abort', () => reject(workspaceErrorReason(signal.reason, true)), { once: true }),
  )
}

function claimBrowserReturn() {
  if (!browserReturn) return null
  const stored = sessionStorage.getItem(storageKey)

  if (!stored) return null

  const flow = JSON.parse(stored) as { provider: TeamOAuthProvider | 'github'; state: string; teamId: string }

  if (
    (flow.provider !== 'github' && !Object.hasOwn(providers, flow.provider)) ||
    browserReturn.get('provider') !== flow.provider ||
    browserReturn.get('state') !== flow.state ||
    !/^[a-f0-9]{48}$/u.test(flow.state) ||
    !/^[a-f0-9]{24}$/u.test(flow.teamId)
  )
    return null

  sessionStorage.removeItem(storageKey)
  if (flow.provider === 'github') {
    return completeGithubInstall(flow.teamId, {
      ...flow,
      code: browserReturn.get('code'),
      error: browserReturn.get('error'),
    }).then(
      (binding) => ({ name: binding.accountLogin || 'GitHub' }),
      (error: unknown) => ({ name: 'GitHub', error }),
    )
  }
  const provider = flow.provider
  const label = providers[provider].label

  return complete(provider, flow.teamId, {
    ...flow,
    code: browserReturn.get('code'),
    error: browserReturn.get('error'),
  }).then(
    (binding) => ({
      name:
        binding.workspaceName ||
        binding.siteName ||
        binding.accountName ||
        binding.username ||
        label,
      provider,
      bindingId: binding.bindingId,
      teamId: flow.teamId,
    }),
    (error: unknown) => {
      void request(cancelPath(provider, flow.teamId, flow.state), 'DELETE').catch(() => {})

      return { name: label, error }
    },
  )
}

let browserResult: ReturnType<typeof claimBrowserReturn> | undefined
let announced = false

export function onWorkspaceTeamOAuth(cb: (result: { name: string; error?: unknown; provider?: TeamOAuthProvider; bindingId?: string; teamId?: string }) => void) {
  if (browserResult === undefined) browserResult = claimBrowserReturn()

  let active = true

  void browserResult?.then((result) => {
    if (active && !announced) {
      announced = true
      cb(result)
    }
  })

  return () => {
    active = false
  }
}
