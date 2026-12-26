import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { customer, enabled, fund } from '@/lib/cloud-admin/fixture.test-support'
import { cloudSummary } from '@/lib/entitlements/summary'
import { createUserSession } from '@/lib/identity/sessions'
import { decideManagedNotice } from '@/lib/managed-ai/consent'
import { sessionCookie } from '@/routes/workspace-client'

import { PILOT_SIZE, SupplierError } from './instabox'

import type { Machine, SupplierOp } from './instabox'
import type { Fleet } from './supplier'
import type { Allocation } from '@/lib/billing/records'

export const isolated = enabled && config.cloud.aiProvider?.baseUrl === 'https://fixture.example/v1'

export async function account() {
  const { teamId, userId, contactId } = await fund(await customer())
  const member = { teamId, userId }
  const { offer, revision } = await cloudSummary(member)

  if (!offer) throw new Error('Expected Cloud offer')
  const { connectionId, version } = offer
  const managedOffer = { revision, connectionId, version }

  await decideManagedNotice(member, randomUUID(), {
    revision,
    version,
    decisionRevision: 0,
    accepted: true,
  })

  return { member, contactId, managedOffer }
}

export async function client(userId: string, teamId: string) {
  const { app } = await import('@/index-app')
  const cookie = `${sessionCookie}=${await createUserSession(userId, { client: 'Cloud fixture' })}`

  return async (
    path: string,
    data?: object,
    key = randomUUID() as string,
    method = data ? 'POST' : 'GET',
  ) => {
    const target = path.startsWith('/') ? path : `/teams/${teamId}/cloud/${path}`

    return app.request(`/_workspace${target}`, {
      method,
      headers: {
        cookie,
        'x-ngertiin-client': 'workspace',
        'content-type': 'application/json',
        'Idempotency-Key': key,
      },
      ...(data ? { body: JSON.stringify(data) } : {}),
    })
  }
}

// Simulate remote effects on the next microtask, including rejected orders.
function response<T extends unknown[], R>(perform: (...args: T) => R) {
  return (...args: T) => Promise.resolve().then(() => perform(...args))
}

function transition(action: string) {
  if (action === 'suspend') return 'suspended'
  if (action === 'stop' || action === 'restore') return 'stopped'

  return 'running'
}

function supplierState() {
  const profile = {
    workspace: 'fixture',
    snapshot: 'fixture-v1',
    templateDigest: `sha256:${'1'.repeat(64)}`,
  }
  const domains = ['backend.invalid', 'files.invalid'] as const
  const machines = new Map<string, Machine>()
  const operations = new Map<string, SupplierOp>()
  const snapshots: Awaited<ReturnType<Fleet['api']['snapshots']>> = [
    {
      id: profile.snapshot,
      orgId: profile.workspace,
      sourceMachineId: 'clean',
      status: 'ready',
      name: 'base',
      template: { digest: profile.templateDigest },
    },
  ]
  const actions: string[] = []
  const flags = {
    loseOrder: false,
    failDelete: false,
    failSnapshot: false,
    slowJoin: false,
    wrongSize: false,
    free: false,
    losePause: false,
  }

  function read(id: string) {
    const item = machines.get(id)

    if (!item) throw new SupplierError(404, 'not_found')

    return item
  }
  function op(machineId: string, type: string) {
    actions.push(type)
    const item = { id: randomUUID(), machineId, type, state: 'succeeded' as const }

    operations.set(item.id, item)

    return item
  }

  return { profile, domains, machines, operations, snapshots, flags, actions, read, op }
}

export function simulatedFleet() {
  const { profile, domains, machines, operations, snapshots, flags, actions, read, op } =
    supplierState()
  const fleet: Fleet = {
    profile,
    domains,
    host: {
      start: response(() => {
        actions.push('join')
      }),
      ready: response(() => {
        return !flags.slowJoin
      }),
      revoke: response((_m: Allocation, remove?: boolean) => {
        actions.push(remove ? 'remove' : 'revoke')
      }),
    },
    api: {
      prepaidUsage: response(() => ({
        periodStart: new Date(Date.now() - 86400_000).toISOString(),
        periodEnd: new Date(Date.now() + 86400_000).toISOString(),
        ratedUntil: new Date().toISOString(),
        costUSD: 0,
        creditRemainingUSD: 5,
        overageUSD: 0,
        starts: { nextStartUSD: 0 },
      })),
      workspaces: response(() => {
        return [
          { id: profile.workspace, tier: flags.free ? 'free' : 'pro', allowedSpecs: [PILOT_SIZE] },
        ]
      }),
      list: response(() => {
        return [...machines.values()]
      }),
      read: response((id) => {
        return read(id)
      }),
      operation: response((id) => {
        const item = operations.get(id)

        if (!item) throw new SupplierError(404, 'missing')

        return item
      }),
      create: response((_key, payload) => {
        const id = randomUUID(),
          now = new Date().toISOString()
        const spec = flags.wrongSize ? { ...PILOT_SIZE, vcpus: 4 } : PILOT_SIZE

        machines.set(id, {
          id,
          state: 'running',
          desiredState: 'running',
          spec,
          createdAt: now,
          orgId: profile.workspace,
          template: { id: 'agent-browser', version: '1', digest: profile.templateDigest },
          snapshot: { id: profile.snapshot },
          metadata: payload.metadata as Record<string, string>,
          storage: { persistent: true, sizeGiB: 20, synced: true, mountPath: '/data' },
          runtime: { ready: true },
          vault: false,
          maxRunMinutes: Number(payload.maxRunMinutes),
          runStartedAt: now,
          autoSuspendAfterSeconds: 1800,
          networkPolicy: { outbound: 'restricted', allowDomains: [...domains] },
        })
        const result = op(id, 'create')

        if (flags.loseOrder) throw new Error('Lost receipt')

        return result
      }),
      act: response((id, action, _key, snapshotId) => {
        const item = read(id)

        if (action === 'delete') {
          if (flags.failDelete) throw new SupplierError(503, 'unavailable')
          machines.delete(id)
        } else {
          const next = transition(action)

          if (action === 'restore' && snapshotId) item.snapshot = { id: snapshotId }
          if (next === 'stopped') item.storage.snapshotSeq = (item.storage.snapshotSeq ?? 0) + 1
          item.desiredState = next
          item.state = next
          item.runStartedAt = next === 'running' ? new Date().toISOString() : null
        }
        const result = op(id, action)

        if (action === 'suspend' && flags.losePause) throw new Error('Lost pause')

        return result
      }),
      update: response((id, _key, body) => {
        const item = read(id)

        item.maxRunMinutes = Number(body.maxRunMinutes)

        return item
      }),
      lease: response((_id, _lease, _key, seconds) => {
        actions.push(seconds ? 'lease' : 'release')
      }),
      snapshots: response(() => {
        return [...snapshots]
      }),
      removeSnapshot: response((id, _key) => {
        if (flags.failSnapshot) throw new Error('Lost snapshot deletion')
        const index = snapshots.findIndex((s) => s.id === id)

        if (index >= 0) snapshots.splice(index, 1)
        actions.push('snapshot')
      }),
      usage: response((id) => {
        return {
          id,
          free: false,
          runningSeconds: 3,
          vcpuSeconds: 6,
          memGiBSeconds: 12,
          diskGiBSeconds: 60,
          egressBytes: 100,
          computeUSD: 0.000014,
          diskUSD: 0.00001,
          egressUSD: 0,
        }
      }),
    },
  }

  return { fleet, machines, operations, snapshots, actions, flags }
}
