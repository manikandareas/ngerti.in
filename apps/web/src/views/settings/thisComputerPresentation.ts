import { t } from '../../i18n/index.ts'
import { isMac } from '../../lib/platform.ts'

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
    description: isMac
      ? 'Use this Mac just for chat. Your Bots work on a remote computer.'
      : 'Use this computer for chat. Your Bots work on a remote computer.',
  },
  {
    id: 'device_bridge',
    title: isMac ? 'Allow control of this Mac' : 'Allow control of this computer',
    badge: 'Private',
    description: isMac
      ? 'Remote Bots can see and control this Mac and its browser after you grant access.'
      : 'Remote Bots can see and control this computer and its browser after you grant access.',
  },
  {
    id: 'full_local_runtime',
    title: isMac ? 'Run Bots on this Mac' : 'Run Bots on this computer',
    description: isMac
      ? 'Run agents directly on this Mac. Keep it awake while they work.'
      : 'Keep this computer awake while your Bots work here.',
  },
]

export const HOST_MESSAGES: Partial<Record<DesktopRuntimeStatus['phase'], string>> = {
  'cli-conflict': t('Check the CLI connection in Settings before starting Desktop.'),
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
