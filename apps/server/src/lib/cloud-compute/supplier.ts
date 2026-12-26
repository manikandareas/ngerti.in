import { config } from '@/config'
import { digest } from '@/lib/billing/mutation'
import { stale } from '@/lib/entitlements/scope'

import { machineHost } from './host'
import { fits, InstaBox, PILOT_SIZE } from './instabox'

import type { Host } from './host'
import type { Machine } from './instabox'
import type { Allocation, Event } from '@/lib/billing/records'

export type Fleet = {
  api: Pick<
    InstaBox,
    | 'workspaces'
    | 'prepaidUsage'
    | 'list'
    | 'read'
    | 'operation'
    | 'create'
    | 'act'
    | 'update'
    | 'lease'
    | 'snapshots'
    | 'removeSnapshot'
    | 'usage'
  >
  profile: { workspace: string; snapshot: string; templateDigest: string }
  domains: readonly [string, string]
  host: Host
}

export type Generation = { fleet: Fleet; machine: Allocation; event: Event }

function computerOrigin(raw?: string) {
  if (!raw) throw new Error('Missing Cloud host origin')
  const url = new URL(raw)

  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/u.test(url.hostname) ||
    url.hostname.endsWith('.localhost') ||
    /^\d+$/u.test(url.hostname.split('.').at(-1) ?? '')
  )
    throw new Error('Invalid Cloud host origin')

  return url
}

// Downloads and model calls use the app. Signed report PUTs use the isolated
// transfer host. Neither the object-store endpoint nor a wildcard is needed.
export function computerOrigins(app: string, files?: string) {
  const backend = computerOrigin(app)
  const uploads = computerOrigin(files)

  if (backend.hostname === uploads.hostname) throw new Error('A separate transfer host is required')

  return { backend, domains: [backend.hostname, uploads.hostname] as const }
}

export function liveFleet(): Fleet | undefined {
  const profile = config.cloud.computer

  if (!profile || config.cloud.fixtures) return
  const { backend, domains } = computerOrigins(
    config.agent.publicBackendUrl ?? config.auth.publicBaseUrl,
    config.fileTransfer.s3.publicEndpoint,
  )
  const api = new InstaBox(profile.getApiKey())

  return {
    api,
    profile,
    domains,
    host: machineHost(api, backend.origin, profile.runtimeVersion),
  }
}

export function opaque(machine: Allocation) {
  return digest('computer', machine.workspace, machine._id)
}

export function minutesAvailable(hardStop: Date, now: Date) {
  // The supplier measures whole minutes from its own start, not from admission.
  // Reserve a full minute for network and scheduling, then check its actual clock.
  return Math.max(0, Math.min(60, Math.floor((hardStop.getTime() - now.getTime()) / 60_000) - 1))
}

export function order(fleet: Fleet, machine: Allocation, maxRunMinutes: number) {
  if (
    !Number.isInteger(maxRunMinutes) ||
    maxRunMinutes < 1 ||
    maxRunMinutes > 60 ||
    machine.restoredDisk ||
    machine.workspace !== fleet.profile.workspace ||
    machine.template !== fleet.profile.snapshot
  )
    throw stale()
  const tag = opaque(machine)

  return {
    name: `ng-${tag.slice(0, 32)}`,
    metadata: { allocation: tag },
    snapshotId: machine.template,
    ...PILOT_SIZE,
    desiredState: 'running',
    maxRunMinutes,
    autoSuspendAfterSeconds: 1800,
    networkPolicy: { outbound: 'restricted', allowDomains: [...fleet.domains] },
  }
}

export async function workspace(fleet: Fleet, scope: 'observe' | 'dedicated' = 'observe') {
  const orgs = await fleet.api.workspaces()
  const org = orgs.find((o) => o.id === fleet.profile.workspace)

  // Create has no workspace selector. Only order or resume with the dedicated
  // supplier account, but keep scoped stop and cleanup available after drift.
  if (!org || (scope === 'dedicated' && orgs.length !== 1)) throw stale()

  return org
}

export function diskId(remote: Machine) {
  return digest(remote.orgId, remote.id, remote.storage.mountPath)
}

export function belongs(fleet: Fleet, machine: Allocation, remote: Machine) {
  if (
    machine.workspace !== fleet.profile.workspace ||
    remote.orgId !== machine.workspace ||
    remote.metadata?.allocation !== opaque(machine)
  )
    return false
  if (machine.machineId) return machine.machineId === remote.id

  return (
    remote.snapshot?.id === machine.template &&
    remote.template.digest === fleet.profile.templateDigest
  )
}

function privateNetwork(fleet: Fleet, remote: Machine) {
  const policy = remote.networkPolicy

  return (
    remote.vault === false &&
    policy?.outbound === 'restricted' &&
    !policy.allowCidrs?.length &&
    policy.allowDomains?.length === fleet.domains.length &&
    fleet.domains.every((domain) => policy.allowDomains?.includes(domain))
  )
}

function matchesDisk(fleet: Fleet, machine: Allocation, remote: Machine) {
  const { restoredDisk } = machine

  if (
    restoredDisk &&
    (!machine.machineId || !machine.diskId || restoredDisk.generation > machine.generation)
  )
    return false

  return (
    machine.template === fleet.profile.snapshot &&
    remote.snapshot?.id === (restoredDisk?.snapshotId ?? machine.template) &&
    remote.template.digest === fleet.profile.templateDigest &&
    remote.storage.persistent &&
    remote.storage.sizeGiB === 20 &&
    remote.storage.mountPath === '/data' &&
    (!machine.diskId || diskId(remote) === machine.diskId)
  )
}

export function qualified(fleet: Fleet, machine: Allocation, remote: Machine) {
  return (
    belongs(fleet, machine, remote) &&
    fits(remote.spec) &&
    !remote.free &&
    matchesDisk(fleet, machine, remote) &&
    privateNetwork(fleet, remote) &&
    remote.autoSuspendAfterSeconds === 1800 &&
    !remote.deleteAt
  )
}

export function sleeping(remote: Machine) {
  return (
    !remote.autoSuspendedAt &&
    (remote.state === 'suspended' || remote.state === 'stopped') &&
    remote.state === remote.desiredState
  )
}

export function proof(machine: Allocation, remote: Machine, reference: string) {
  if (!remote.orgId || remote.orgId !== machine.workspace) throw stale()

  return {
    workspace: remote.orgId,
    machineId: remote.id,
    diskId: diskId(remote),
    observedAt: new Date(),
    reference,
  }
}

export function ceiling(remote: Machine) {
  const startedAt = new Date(remote.runStartedAt ?? '')
  const hardStop = new Date(startedAt.getTime() + remote.maxRunMinutes * 60_000)

  return { startedAt, hardStop }
}

export function bounded(machine: Allocation, remote: Machine) {
  const { startedAt, hardStop } = ceiling(remote)

  return (
    startedAt.getTime() <= Date.now() &&
    hardStop.getTime() > Date.now() &&
    hardStop <= machine.hardStop &&
    remote.maxRunMinutes >= 1 &&
    remote.maxRunMinutes <= 60
  )
}
