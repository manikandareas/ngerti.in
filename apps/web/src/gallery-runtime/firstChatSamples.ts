import { claude, cloud, codex, pi, runtime, teamKey, introSettings } from './samples'

import type { Route } from './journeys'
import type { AgentDevice } from '../api/device-types'
import type { RuntimeInstance } from '../types/runtime'

export const sharedHost: RuntimeInstance = {
  ...pi,
  id: 'workspace-pi',
  kind: 'managed',
  label: 'Workspace Pi',
  local: undefined,
  chat: { privateComputer: false, blocked: 'key_required', keys: pi.chat?.keys ?? [] },
}

export const savedKey = `${sharedHost.id}#key:${teamKey.connectionId}`

export const chatState = (id?: string, connection?: string) => {
  if (connection === teamKey.connectionId) return 'teamChat'
  if (id?.startsWith(claude.id)) return 'claudeChat'
  if (id?.startsWith(runtime('opencode').id)) return 'openCodeChat'
  if (id?.startsWith(pi.id)) return 'piChat'

  return id ? 'codexChat' : 'later'
}

export function firstSettings({ current: { screen }, state }: Route) {
  if (!['pendingBot', 'restoredBot', 'intro'].includes(screen)) return introSettings
  if (state === 'reconnect' || state === 'claudeChat')
    return { ...introSettings, setupRuntimeId: claude.id }
  if (['later', 'normal', 'codexChat', 'personalReady', 'teamReady'].includes(state))
    return introSettings

  return { ...introSettings, setupRuntimeId: pi.id, setupConnectionId: teamKey.connectionId }
}

export function keyHost(state: string, revision = state): RuntimeInstance {
  const key = pi.chat?.keys[0]

  if (!key) throw new Error('The sample Pi account must include a key.')
  const reasons: Record<string, string> = {
    checkingKey: 'unavailable',
    catalog: 'catalog_unavailable',
    orgModel: 'model_unavailable',
    personalModel: 'models_required',
    blockedPersonal: 'unavailable',
    pausedOwner: 'offline',
    offline: 'offline',
  }
  const offline = state === 'pausedOwner' || state === 'offline'
  const scope = ['personalModel', 'blockedPersonal'].includes(state) ? 'personal' : key.scope

  return {
    ...pi,
    ...(offline && pi.local && { local: { ...pi.local, online: false } }),
    chat: {
      privateComputer: true,
      blocked: 'key_required',
      keys: ['revoked', 'admin'].includes(state)
        ? []
        : [{ ...key, scope, revision, blocked: reasons[state] }],
    },
  }
}

export function privateAccounts(state: string): RuntimeInstance[] {
  switch (state) {
    case 'normal':
    case 'several':
      return [claude, codex, pi]
    case 'reconnect':
      return [runtime('claude-code', cloud, false)]
    case 'later':
      return [runtime('codex', cloud, false)]
    case 'claudeChat':
    case 'models':
      return [claude]
    case 'missing':
      return []
    case 'personalReady':
    case 'single':
    case 'codexChat':
      return [codex]
    default:
      return [keyHost(state)]
  }
}

export function homeCatalog(
  route: Route,
  created: boolean,
  connection: string,
): RuntimeInstance[] | undefined {
  const {
    journey: { id },
    current: { screen },
    state,
  } = route

  if (id === 'first' && ['accounts', 'codex'].includes(screen)) return privateAccounts('later')
  const ready = created && connection !== 'waiting'

  if (id === 'home' || id === 'workspace') {
    // The grant is visible on the shared server first. Only a private host can start this chat.
    if (!ready) return [sharedHost]
    if (state === 'later') return [pi]

    return privateAccounts(state === 'normal' ? 'team' : state)
  }
  if (id === 'pending' || screen === 'intro')
    return connection === 'restored' ? [pi] : privateAccounts(state)
  if (id === 'personal') {
    if (!ready) return []
    if (screen === 'homeReady') return [codex]

    return [runtime('codex', cloud, false), runtime('pi', cloud, false)]
  }

  return undefined
}

export function pausedDevice(state: string): AgentDevice {
  let access: AgentDevice['access'] = 'owner'

  if (state === 'manager') access = 'manage'
  if (state === 'noManage') access = 'use'

  return {
    ...cloud,
    access,
    privateComputer: access === 'owner',
    online: false,
    ownerUserId: access === 'owner' ? cloud.ownerUserId : 'nadia',
    box: { provider: 'docker', state: state === 'offline' ? 'running' : 'paused' },
  }
}

// Keep the preview identical to the one-time message in bot-onboarding.ts.
export function openingText(name: string) {
  return `Hi ${name.trim() || 'Bot'}! Help me set up my workspace and get started.`
}
