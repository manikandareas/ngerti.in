import { AGENT_PROVIDER } from '../types/runtime'

import type { AgentDevice } from '../api/device-types'
import type { SessionConfigPick, SessionConfigState } from '../api/session-config-types'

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

export const codex = runtime('codex')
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
