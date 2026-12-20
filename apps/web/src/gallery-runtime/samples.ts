import { AGENT_PROVIDER } from '../types/runtime'

import type { Route } from './journeys'
import type { AgentDevice } from '../api/device-types'
import type { ConversationMoveCheck } from '../api/project-moves'
import type { SessionConfigPick, SessionConfigState } from '../api/session-config-types'
import type { ProviderConnection } from '../types/provider-connections'
import type { AgentProvider, RuntimeInstance } from '../types/runtime'

export const user = { id: 'gallery', name: 'Ayu Tan', email: 'ayu@studio.example', username: 'ayu' }
export const teamId = 'runtime-gallery'
const createdAt = '2026-12-15T09:00:00Z'

export const cloud: AgentDevice = {
  deviceId: 'cloud',
  label: 'Cloud computer',
  platform: 'linux',
  ownerUserId: user.id,
  online: true,
  access: 'owner',
  privateComputer: true,
  box: { provider: 'docker', state: 'running' },
}
export const mac: AgentDevice = {
  deviceId: 'mac',
  label: 'Studio Mac',
  platform: 'darwin',
  ownerUserId: user.id,
  online: true,
  access: 'owner',
  privateComputer: true,
}

export function runtime(
  provider: AgentProvider,
  device = cloud,
  signedIn = true,
  name?: string,
): RuntimeInstance {
  const label = name ?? AGENT_PROVIDER[provider].label

  return {
    id: `local_${device.ownerUserId ?? user.id}_${device.deviceId}_${provider}${name ? '_2' : ''}`,
    label: `${label} · ${device.label}`,
    provider,
    status: 'active',
    kind: 'local',
    createdAt,
    local: {
      ownerUserId: device.ownerUserId ?? user.id,
      deviceId: device.deviceId,
      deviceLabel: device.label,
      online: device.online,
      signedIn,
      agentLabel: label,
      everSignedIn: signedIn ? true : undefined,
      ...(device.box && { box: { provider: device.box.provider } }),
      ...(device.access === 'use' && { shared: { level: 'full' } }),
    },
    chat: {
      privateComputer: Boolean(device.privateComputer),
      keys: [],
      blocked: signedIn ? undefined : 'sign_in_required',
    },
  }
}

export const claude = runtime('claude-code')
export const codex = runtime('codex')
export const teamKey: ProviderConnection = {
  connectionId: 'research',
  ownerId: user.id,
  teamId,
  scope: 'org',
  label: 'Research',
  provider: 'openai-api',
  billingMode: 'api_key',
  backing: 'control_plane_proxy',
  status: 'ready',
  hasSecret: true,
  canManage: true,
  createdAt,
  updatedAt: createdAt,
}
export const pi: RuntimeInstance = {
  ...runtime('pi'),
  chat: {
    privateComputer: true,
    blocked: 'key_required',
    keys: [
      { connectionId: teamKey.connectionId, label: teamKey.label, scope: 'org', revision: '1' },
    ],
  },
}
export const external: RuntimeInstance = {
  id: 'external',
  kind: 'external',
  label: 'studio.example',
  provider: 'codex',
  connection: 'paired',
  status: 'active',
  createdAt,
  chat: { privateComputer: false, keys: [] },
}

export function modelConfig(runtimeId: string, pick: SessionConfigPick): SessionConfigState {
  const models = runtimeId.includes('claude')
    ? ['Sonnet 4.5', 'Opus 4.5', 'Haiku 4.5']
    : ['GPT-5.2', 'GPT-5.1 Codex', 'GPT-5 mini']

  return {
    status: 'ready',
    options: [
      {
        id: 'model',
        name: 'Model',
        kind: 'model',
        currentValue: pick.model ?? models[0],
        options: models.map((name) => ({ name, value: name })),
      },
      {
        id: 'effort',
        name: 'Reasoning effort',
        kind: 'effort',
        currentValue: pick.effort ?? 'medium',
        options: ['Low', 'Medium', 'High'].map((name) => ({ name, value: name.toLowerCase() })),
      },
    ],
  }
}

export function moveSample({ journey, state }: Route) {
  const shared = state === 'shared' || journey.id === 'access'
  const project = journey.id === 'project'
  let device: AgentDevice = mac

  if (shared)
    device = {
      ...mac,
      label: 'Raka’s Mac',
      access: 'use',
      ownerUserId: 'raka',
      privateComputer: false,
    }
  else if (state === 'same' || journey.id === 'fallback') device = cloud
  const target = runtime('codex', device)
  const check: ConversationMoveCheck = {
    computer: device,
    canGrant: state === 'grant',
    losing: shared || state === 'grant' ? [{ id: 'nadia', name: 'Nadia' }] : [],
    impact: {
      revision: 'preview',
      from: claude.label,
      to: target.label,
      computer: device.label,
      billing: 'account',
      account: 'Codex',
      routines: 1,
      children: 2,
    },
    ...(project && {
      projectDestination: {
        required: true,
        sameComputer: device === cloud,
        projects:
          state === 'empty'
            ? []
            : [
                { id: 'studio', name: 'Studio Web', rootPath: '/projects/studio', revision: 1 },
                { id: 'mobile', name: 'Mobile', rootPath: '/projects/mobile', revision: 2 },
              ],
        ...(state === 'pending' && {
          pending: {
            operationId: 'preview',
            projectId: 'studio',
            selection: { mode: 'worktree', baseRef: 'main' },
          },
        }),
      },
    }),
  }

  return { device, target, check }
}

export const introSettings = {
  status: 'setup' as const,
  chiefRevision: 1,
  revision: 1,
  timeZone: 'Asia/Makassar',
  activeHours: { from: 8, until: 17 },
  candidates: [],
  differingSchedules: false,
  deliveryWarning: false,
}
