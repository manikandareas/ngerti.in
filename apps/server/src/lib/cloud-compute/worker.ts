import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { runCloudNotifications } from '@/lib/cloud-admin/delivery'
import { AppError } from '@/lib/errors'
import { stopWork } from '@/lib/metering/stop'
import { logEvent } from '@/lib/observability'

import { take, uncertain } from './commands'
import { idleComputers, sweepOperations } from './dispatch'
import { maintainLeases, reconcileInventory } from './inventory'
import { maintainRetention } from './retention'
import { pauseHost, removeHost, requestStop } from './shutdown'
import { requireDemand, startComputer } from './start'
import { liveFleet } from './supplier'
import { refreshUsage } from './usage'

import type { Fleet } from './supplier'
import type { Event } from '@/lib/billing/records'

const worker = randomUUID()
const commands: Event['kind'][] = ['provision', 'resume', 'pause', 'delete', 'stop']

async function processCommand(fleet: Fleet, event: Event) {
  if (event.kind === 'stop') return requestStop(event)
  const machine = await cloudStore().allocations.findOne({
    _id: event.target,
    generation: event.generation,
    live: true,
    workspace: fleet.profile.workspace,
  })

  if (!machine) return
  const start = event.kind === 'provision' || event.kind === 'resume'

  if (start && event.state === 'queued' && !(await requireDemand(machine))) return
  const command = await take(event, machine, worker).catch(async (error: unknown) => {
    if (!(error instanceof AppError) || !start) throw error
    await cloudTransaction((tx) => stopWork(tx, machine))

    return null
  })

  if (!command) return
  const job = { fleet, event, machine, command }

  try {
    if (start) await startComputer(job)
    else if (event.kind === 'pause') await pauseHost(job)
    else if (event.kind === 'delete') await removeHost(job)
  } catch {
    await uncertain(job)
    logEvent('warn', 'cloud.confirmation_pending', {
      kind: event.kind,
      generation: event.generation,
    })
  }
}

// Multiple server replicas can observe the same outbox. Exclusive observation
// also covers the gap between committing intent and recording a supplier reply.
async function observe(fleet: Fleet, candidate: Event) {
  const { events } = cloudStore()
  const now = new Date()
  const id = randomUUID()
  const event = await events.findOneAndUpdate(
    {
      _id: candidate._id,
      state: candidate.state,
      nextAt: { $lte: now },
      $or: [{ observer: { $exists: false } }, { 'observer.until': { $lte: now } }],
    },
    { $set: { observer: { id, until: new Date(now.getTime() + 90_000) } } },
    { returnDocument: 'after' },
  )

  if (!event) return
  try {
    await processCommand(fleet, event)
  } finally {
    await events.updateOne({ _id: event._id, 'observer.id': id }, { $unset: { observer: '' } })
  }
}

async function inspect(fleet: Fleet) {
  try {
    return await reconcileInventory(fleet)
  } catch {
    logEvent('error', 'cloud.inventory_failed', {})

    return false
  }
}

export async function stepFleet(fleet: Fleet, scan = false) {
  await idleComputers()
  await sweepOperations()
  const events = await cloudStore()
    .events.find({
      kind: { $in: commands },
      state: { $ne: 'done' },
      nextAt: { $lte: new Date() },
    })
    .sort({ at: 1 })
    .toArray()
  const starting = events.some((e) => e.kind === 'provision' && e.state === 'queued')
  const clean = (!scan && !starting) || (await inspect(fleet))
  const next = events.filter((e) => clean || e.kind !== 'provision' || e.state !== 'queued')
  const process = async (event: Event) => {
    try {
      await observe(fleet, event)
    } catch {
      logEvent('warn', 'cloud.command_unavailable', {
        kind: event.kind,
        generation: event.generation,
      })
    }
  }

  // A late create and its pause may coexist. The pause can proceed only
  // after the start receipt has established the supplier interval.
  await Promise.all(next.filter((e) => e.kind === 'stop').map(process))
  const targets = new Set<string>()
  const unique = next.filter((event) => {
    if (event.kind === 'stop' || targets.has(event.target)) return false
    targets.add(event.target)

    return true
  })

  await Promise.all(unique.map(process))
  await sweepOperations()
}

function interval(task: () => Promise<void>, ms: number, label: string) {
  let active: Promise<void> | undefined

  function tick() {
    active ??= task()
      .catch(() => {
        logEvent('error', 'cloud.worker_failed', { task: label })
      })
      .finally(() => {
        active = undefined
      })
  }
  tick()
  const timer = setInterval(tick, ms)

  return async () => {
    clearInterval(timer)
    await active
  }
}

export function startComputerWorker() {
  const fleet = liveFleet()
  const timers: (() => Promise<void>)[] = []

  if (!config.cloud.fixtures) timers.push(interval(runCloudNotifications, 15_000, 'notifications'))
  if (fleet) {
    const checked = new Date(0)

    timers.push(
      interval(
        async () => {
          const scan = Date.now() - checked.getTime() >= 240_000

          await stepFleet(fleet, scan)
          if (scan) checked.setTime(Date.now())
        },
        2000,
        'commands',
      ),
      interval(() => maintainLeases(fleet), 10_000, 'activity'),
      interval(() => refreshUsage(fleet), 900_000, 'supplier_usage'),
      interval(maintainRetention, 15_000, 'retention'),
    )
  }

  return async () => {
    await Promise.all(timers.map((stop) => stop()))
  }
}
