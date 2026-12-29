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
    title: 'Use a remote computer',
    badge: 'Default',
    description: 'Use this Mac just for chat. Your Bots work on a remote computer.',
  },
  {
    id: 'device_bridge',
    title: 'Allow control of this Mac',
    badge: 'Private',
    description: 'Remote Bots can see and control this Mac and its browser after you grant access.',
  },
  {
    id: 'full_local_runtime',
    title: 'Run Bots on this Mac',
    description: 'Run agents directly on this Mac. Keep it awake while they work.',
  },
]

export const HOST_MESSAGES: Partial<Record<DesktopRuntimeStatus['phase'], string>> = {
  'cli-conflict': t('Ngertiin CLI is already active on this Mac; resolve the conflict above.'),
  'memory-pressure': t('Local runtime is off because the Mac is low on memory.'),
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
