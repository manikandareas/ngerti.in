import { config } from '@/config'
import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { estimateComputerCostNanoUsd } from '@/lib/cloud-admin/fleet-rules'
import { stale } from '@/lib/entitlements/scope'
import { confirmReady } from '@/lib/metering/observations'
import { confirmUnstarted } from '@/lib/metering/outcomes'
import { stopWork } from '@/lib/metering/stop'
import { logEvent } from '@/lib/observability'

import { contain, markStep, recordObservation, recordOrder } from './commands'
import { hasDemand } from './handoff'
import { fits, SupplierError } from './instabox'
import {
  belongs,
  bounded,
  ceiling,
  minutesAvailable,
  order,
  proof,
  qualified,
  sleeping,
  workspace,
} from './supplier'

import type { Job } from './commands'
import type { Machine } from './instabox'
import type { Allocation } from '@/lib/billing/records'

export function requireDemand(machine: Allocation) {
  return cloudTransaction(async (tx) => {
    const current = await cloudStore().allocations.findOne(
      {
        _id: machine._id,
        generation: machine.generation,
        live: true,
        state: 'provisioning',
        desired: 'running',
      },
      { session: tx.session },
    )

    if (!current) return false
    if (current.deadline > tx.now && (await hasDemand(tx, current))) return true
    await stopWork(tx, current)

    return false
  })
}

async function noOrder({ command, event }: Job) {
  return confirmUnstarted(command, {
    reference: digest('declined', command.id),
    supplierKey: command.supplierKey,
    observedAt: new Date(),
    outcome: event.kind === 'provision' ? 'not_created' : 'remained_paused',
  })
}

// The local ledger reserves grants. The supplier also sees consumption outside
// this deployment and rates it hourly. Keep the cleanup and reporting reserve.
async function prepaid(job: Job, minutes: number) {
  const budget = config.cloud.budget

  if (!budget) return config.cloud.fixtures
  if (!budget.computerUsageCents) return true
  const cost = await job.fleet.api.prepaidUsage(job.machine.workspace)
  const now = Date.now()
  const rated = Date.parse(cost.ratedUntil)
  const required =
    budget.computerReserveCents / 100 + estimateComputerCostNanoUsd(minutes * 60) / 1e9

  return (
    now >= Date.parse(budget.start) &&
    now + minutes * 60_000 <= Date.parse(budget.end) &&
    rated >= Date.parse(cost.periodStart) &&
    rated <= now &&
    now - rated <= 2 * 3600_000 &&
    now + minutes * 60_000 <= Date.parse(cost.periodEnd) &&
    cost.overageUSD === 0 &&
    (job.event.kind !== 'provision' || cost.starts.nextStartUSD === 0) &&
    cost.creditRemainingUSD >= required &&
    cost.costUSD + required <= budget.computerUsageCents / 100
  )
}

async function prepare(job: Job) {
  const { fleet, machine, event, command } = job
  const { api, profile } = fleet
  const org = await workspace(fleet, 'dedicated')

  if (
    machine.workspace !== org.id ||
    org.tier.toLowerCase() === 'free' ||
    !org.allowedSpecs.some((s) => fits(s))
  )
    return
  const maxMinutes = minutesAvailable(machine.hardStop, new Date())

  if (!maxMinutes || profile.snapshot !== machine.template || !(await prepaid(job, maxMinutes)))
    return
  if (event.kind === 'provision') {
    const baseline = (await api.snapshots()).find((s) => s.id === profile.snapshot)

    if (
      baseline?.orgId !== org.id ||
      baseline.status !== 'ready' ||
      baseline.template?.digest !== profile.templateDigest
    )
      return
    const payload = order(fleet, machine, maxMinutes)

    return {
      maxMinutes,
      action: 'create' as const,
      send: () => api.create(command.supplierKey, payload),
    }
  }

  return prepareResume(job, maxMinutes)
}

async function prepareResume({ fleet, machine, command }: Job, maxMinutes: number) {
  const { api } = fleet
  const id = machine.machineId

  if (!id) throw stale()
  const previous = await api.read(id)

  // An unsynced disk pins this machine to its last host. Only checkpoint
  // restore needs a completed storage upload, not a same-machine wake.
  if (!sleeping(previous) || !qualified(fleet, machine, previous)) {
    await contain(machine, 'state_mismatch')

    return
  }
  const next = await api.update(id, digest(command.supplierKey, 'bound'), {
    maxRunMinutes: maxMinutes,
  })

  if (!sleeping(next) || !qualified(fleet, machine, next) || next.maxRunMinutes !== maxMinutes)
    return
  const action: 'resume' | 'start' = next.state === 'suspended' ? 'resume' : 'start'

  return { maxMinutes, action, send: () => api.act(id, action, command.supplierKey) }
}

// Only a fresh claim may order a Computer. If a process dies between the
// durable intent and the receipt, subsequent workers can only observe it.
async function sendOrder(job: Job) {
  const request = await prepare(job).catch(() => {
    logEvent('warn', 'cloud.computer_preflight_failed', { kind: job.event.kind })
  })

  if (!request || !(await requireDemand(job.machine))) return noOrder(job)
  await markStep(job, {
    providerAction: request.action,
    providerStep: 'prepared',
    maxMinutes: request.maxMinutes,
  })
  try {
    const accepted = await request.send()

    await recordOrder(job, accepted)
  } catch (error) {
    if (error instanceof SupplierError && [400, 401, 402, 403, 422, 429].includes(error.status))
      return noOrder(job)
    throw error
  }
}

async function findCandidate(job: Job) {
  const { fleet, machine, event } = job

  if (machine.machineId) return fleet.api.read(machine.machineId)
  const inventory = await fleet.api.list()
  const candidates = inventory.filter(
    (remote) =>
      belongs(fleet, machine, remote) && Date.parse(remote.createdAt) >= event.at.getTime() - 1000,
  )
  const remote = candidates.at(0)

  if (!remote || candidates.length !== 1) throw stale()
  await cloudStore().allocations.updateOne(
    {
      _id: machine._id,
      generation: machine.generation,
      machineId: { $exists: false },
      live: true,
    },
    { $set: { machineId: remote.id } },
  )

  return remote
}

async function observed(job: Job, remote: Machine) {
  const { fleet, machine, event, command } = job
  const { startedAt, hardStop } = ceiling(remote)
  const at = Number.isFinite(startedAt.getTime()) ? startedAt : event.startedAt

  if (!at || at < event.at || at.getTime() > Date.now()) throw stale()
  const receipt = proof(
    machine,
    remote,
    event.providerOperationId ?? digest(event._id, 'inventory'),
  )
  const approved =
    qualified(fleet, machine, remote) &&
    bounded(machine, remote) &&
    remote.maxRunMinutes === event.maxMinutes
  const expected =
    machine.desired === 'running' &&
    machine.state === 'provisioning' &&
    machine.deadline > receipt.observedAt

  if (!approved || !expected) {
    if (!approved && expected) await contain(machine, 'spec_mismatch', event.kind === 'provision')
    await confirmReady(command, {
      ...receipt,
      deviceId: '',
      startedAt: at,
      hardStop: receipt.observedAt,
    })

    return
  }

  return connectHost(job, remote, { ...receipt, startedAt: at, hardStop })
}

async function connectHost(
  job: Job,
  remote: Machine,
  receipt: ReturnType<typeof proof> & { startedAt: Date; hardStop: Date },
) {
  const { fleet, machine, event, command } = job

  if (!remote.runtime.ready || remote.state !== 'running' || remote.desiredState !== 'running')
    return
  if (event.providerStep !== 'joining') {
    if (!(await requireDemand(machine))) return
    await markStep(job, { providerStep: 'joining', startedAt: receipt.startedAt })
    await fleet.host.start(machine, remote.id)

    return
  }
  if (!(await fleet.host.ready(machine))) return
  const ready = await confirmReady(command, {
    ...receipt,
    deviceId: machine.deviceId,
  })

  if (!ready) await fleet.host.revoke(machine)
}

async function failedOrder(job: Job) {
  const { machine, event, fleet } = job
  const remote = await findCandidate(job).catch(async (error: unknown) => {
    if (event.kind !== 'provision' || !(error instanceof SupplierError) || error.status !== 404)
      throw error
    await workspace(fleet)
    if (
      (await fleet.api.list()).some((m) => m.id === machine.machineId || belongs(fleet, machine, m))
    )
      throw stale()

    return null
  })

  // Only a terminal failure plus scoped absence can close a failed create.
  if (!remote) return noOrder(job)
  if (!belongs(fleet, machine, remote)) throw stale()
  if (event.kind === 'resume' && sleeping(remote) && !remote.runStartedAt) return noOrder(job)
  await contain(machine, 'setup_failed', event.kind === 'provision')
  // A retained but never booted failed order still needs explicit deletion.
  // Preserve the supplier interval as platform overhead until a stop is proven.
  const at = remote.runStartedAt ? new Date(remote.runStartedAt) : null
  const receipt = proof(machine, remote, event.providerOperationId ?? event._id)

  await confirmReady(job.command, {
    ...receipt,
    deviceId: '',
    startedAt: at,
    hardStop: receipt.observedAt,
  })
}

export async function startComputer(job: Job) {
  const { event, fleet, machine } = job

  if (event.state === 'queued') return sendOrder(job)
  if (!event.providerStep) return noOrder(job)
  if (event.providerOperationId) {
    const op = await fleet.api.operation(event.providerOperationId)

    if (op.machineId !== machine.machineId || op.type !== event.providerAction) throw stale()
    if (op.state === 'queued' || op.state === 'running') return
    if (op.state === 'failed') return failedOrder(job)
  }
  const remote = await findCandidate(job)

  if (!belongs(fleet, machine, remote)) throw stale()
  await recordObservation(machine, remote)
  if (!event.providerOperationId && event.kind === 'resume' && sleeping(remote)) throw stale()
  if (remote.runStartedAt || event.startedAt) return observed(job, remote)

  return missingStart(job, remote)
}

async function missingStart(job: Job, remote: Machine) {
  const { event, machine } = job

  if (remote.state === 'creating' || remote.state === 'starting' || remote.state === 'resuming')
    return
  if (event.kind === 'resume' && machine.desired === 'running' && !event.providerOperationId)
    throw stale()
  await contain(machine, 'setup_failed', event.kind === 'provision')
  const receipt = proof(
    machine,
    remote,
    event.providerOperationId ?? digest(event._id, 'unconfirmed'),
  )

  await confirmReady(job.command, {
    ...receipt,
    deviceId: '',
    startedAt: null,
    hardStop: receipt.observedAt,
  })
}
