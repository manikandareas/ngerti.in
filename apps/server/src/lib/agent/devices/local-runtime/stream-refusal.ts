import {
  supportsBrowserDownload,
  supportsWindowsProjects,
  capabilityForPurpose,
  tunnelHasCapability,
  tunnelModeOf,
} from './protocol'
import type { LocalAgentProvider, LocalRuntimeStatus, TunnelPurpose } from './protocol'

export type DeviceStreamTarget = {
  /** The transport owner: routes to the tunnel, grants nothing. */
  userId: string
  /** Who this stream acts for, already authorized by the caller. */
  actorId: string
  deviceId: string
  teamId: string
  purpose: TunnelPurpose
  projectProtocol?: 'windows-v1'
  browserDownload?: true
  cuaProtocol?: 'native-v1'
  provider?: LocalAgentProvider
  instanceId?: string
}
const CAPABILITY: Partial<Record<TunnelPurpose, keyof LocalRuntimeStatus>> = {
  attachments: 'localAttachments',
  exec: 'localExec',
  upload: 'localUpload',
  download: 'localDownload',
  terminal: 'localTerminal',
  cua: 'localCua',
  browser: 'localBrowser',
  browserView: 'localBrowserView',
  projectBrowser: 'localProjectBrowser',
  instances: 'agentInstances',
}

/** Why a connected computer cannot take this stream; the person still reads "offline". */
export function deviceStreamRefusal(
  status: LocalRuntimeStatus | undefined,
  target: DeviceStreamTarget,
) {
  if (status && tunnelModeOf(status) === 'bridge' && target.actorId !== target.userId) {
    return 'bridge_owner_only'
  }
  if (
    target.browserDownload &&
    (target.actorId !== target.userId ||
      target.purpose !== 'browser' ||
      !supportsBrowserDownload(status))
  )
    return 'capability_missing'
  if (target.projectProtocol && (target.purpose !== 'exec' || !supportsWindowsProjects(status)))
    return 'capability_missing'
  if (
    target.purpose === 'cua' &&
    (target.cuaProtocol !== status?.cuaProtocol ||
      (target.cuaProtocol && target.actorId !== target.userId))
  )
    return 'capability_missing'
  if (target.cuaProtocol && target.purpose !== 'cua') return 'capability_missing'
  const capability = CAPABILITY[target.purpose]

  // The per-purpose flag stays mandatory (e.g. `terminal` never rides on `localExec`);
  // an advertised capability set can only narrow it further.
  if (capability && status?.[capability] !== true) return 'capability_missing'
  const requiredCap = capabilityForPurpose(target.purpose)

  if (
    requiredCap &&
    (status?.capabilities !== undefined || tunnelModeOf(status) === 'bridge') &&
    !tunnelHasCapability(status, requiredCap)
  ) {
    return 'capability_missing'
  }
  if (
    target.instanceId !== undefined &&
    !status?.instances?.some(
      (instance) =>
        instance.instanceId === target.instanceId && instance.provider === target.provider,
    )
  ) {
    return 'instance_missing'
  }
}
