import { t } from '../../i18n/index.ts'

import { BOX_BADGE } from './boxPresentation.ts'

import type { MachineState } from './boxPresentation'
import type { RuntimeStatusView } from './runtimePresentation'
import type { LocalRuntimeState } from '../../api/device-types'
import type { DesktopMode, DesktopRuntimeStatus } from '../../workspace-oauth'

export const MODES: {
  id: DesktopMode
  title: string
  badge?: string
  description: string
}[] = [
  {
    id: 'client_only',
    title: 'Thin client',
    badge: 'Default',
    description: 'Bots run on your server. This computer only displays your workspace.',
  },
  {
    id: 'device_bridge',
    title: 'Device bridge',
    badge: 'Private',
    description:
      'Server Bots can use this browser and approved local tools. AI credentials stay on your server.',
  },
  {
    id: 'full_local_runtime',
    title: 'Full local',
    description: 'Run Bots on this computer. Keep it awake while they work.',
  },
]

export const HOST_MESSAGES: Partial<Record<DesktopRuntimeStatus['phase'], string>> = {
  'cli-conflict': t(
    'Ngertiin CLI is already active on this computer. Choose which app should stay connected.',
  ),
  'memory-pressure': t('Local runtime stopped because this computer is low on memory.'),
  'memory-measurement-unavailable': t(
    'Local runtime is off because memory usage could not be measured.',
  ),
  disconnected: t('This computer was disconnected from the workspace.'),
  failed: t('Local runtime could not start.'),
  unavailable: t('Local runtime is unavailable in this build.'),
  running: t('Local runtime host running'),
}

type Down = Exclude<NonNullable<LocalRuntimeState['connection']>, 'online'>

const WHY_DOWN: Record<Down, RuntimeStatusView> = {
  reconnecting: { label: t('Reconnecting…'), tone: 'pending' },
  superseded: { label: t('In use by another app'), tone: 'off' },
  revoked: { label: t('Access removed'), tone: 'error' },
}

/**
 * A computer's status, from the same state its picture follows, so the two never disagree.
 * When this computer is not running, its own connection says why, never a bare Offline.
 */
export function computerBadge(
  state: MachineState,
  connection?: LocalRuntimeState['connection'],
): RuntimeStatusView {
  if (state === 'running' || !connection || connection === 'online') return BOX_BADGE[state]

  return WHY_DOWN[connection]
}
