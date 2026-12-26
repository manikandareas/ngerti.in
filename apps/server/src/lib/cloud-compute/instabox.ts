import { z } from 'zod'

// The SDK creates a fresh idempotency key on every invocation. Lifecycle writes
// must keep the key recorded by the outbox, even across process restarts.
import { id, machine, operation, snapshot, usagePage, workspace } from './instabox-schema'

import type { Machine } from './instabox-schema'

export { PILOT_SIZE, fits } from './instabox-schema'
export type { Machine, Size, SupplierOp } from './instabox-schema'

export class SupplierError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super('Computer supplier request failed')
  }
}

type Request = {
  key: string
  method: 'DELETE' | 'PATCH' | 'PUT' | 'POST'
  body?: unknown
  confirm?: string
  timeoutMs?: number
}

type Transport = (url: string, init: RequestInit) => Promise<Response>

export class InstaBox {
  readonly #apiKey: string
  readonly #transport: Transport
  constructor(key: string, transport: Transport = fetch) {
    this.#apiKey = key
    this.#transport = transport
  }

  private async request(path: string, change?: Request): Promise<unknown> {
    const headers = new Headers({ 'X-API-Key': this.#apiKey, Accept: 'application/json' })

    if (change) {
      headers.set('Idempotency-Key', id.parse(change.key))
      if (change.confirm) headers.set('X-Confirm-Delete', id.parse(change.confirm))
      if (change.body) headers.set('Content-Type', 'application/json')
    }
    const response = await this.#transport(`https://api.instabox.sh/v1/${path}`, {
      headers,
      method: change?.method ?? 'GET',
      redirect: 'error',
      body: change?.body ? JSON.stringify(change.body) : undefined,
      signal: AbortSignal.timeout(change?.timeoutMs ?? 15_000),
    })

    if (!response.ok) {
      const reason = z
        .object({ error: z.object({ code: id }) })
        .safeParse(await response.json().catch(() => null))

      throw new SupplierError(response.status, reason.data?.error.code ?? 'supplier_error')
    }
    if (response.status === 204) return null

    return response.json()
  }

  async workspaces() {
    return z.object({ orgs: z.array(workspace) }).parse(await this.request('orgs')).orgs
  }

  async prepaidUsage(workspace: string) {
    const usd = z.number().finite().nonnegative()
    const { usage } = z
      .object({
        id: z.literal(workspace),
        limits: z.object({ spendCapUSD: z.literal(0) }),
        usage: z.object({
          periodStart: z.string().datetime(),
          periodEnd: z.string().datetime(),
          ratedUntil: z.string().datetime(),
          costUSD: usd,
          creditRemainingUSD: usd,
          overageUSD: usd,
          starts: z.object({ nextStartUSD: usd }),
        }),
      })
      .parse(await this.request(`orgs/${id.parse(workspace)}`))

    return usage
  }

  async list() {
    const result: Machine[] = []
    const page = z.object({ machines: z.array(machine), nextCursor: z.string().nullish() })
    const seen = new Set<string>()
    let cursor: string | null | undefined

    do {
      if (result.length >= 1000) throw new SupplierError(409, 'inventory_limit')
      const pageCursor = cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''
      const data = page.parse(await this.request(`machines?limit=100${pageCursor}`))

      result.push(...data.machines)
      cursor = data.nextCursor
      if (cursor) {
        if (seen.has(cursor) || !data.machines.length) throw new SupplierError(409, 'invalid_page')
        seen.add(cursor)
      }
    } while (cursor)

    return result
  }

  async read(machineId: string) {
    const record = machine.parse(await this.request(`machines/${id.parse(machineId)}`))

    if (record.id !== machineId) throw new SupplierError(409, 'machine_mismatch')

    return record
  }

  async operation(operationId: string) {
    const item = operation.parse(await this.request(`operations/${id.parse(operationId)}`))

    if (item.id !== operationId) throw new SupplierError(409, 'operation_mismatch')

    return item
  }

  async create(key: string, body: Record<string, unknown>) {
    const item = operation.parse(
      await this.request('machines', {
        method: 'POST',
        key,
        body: {
          ...body,
          vault: false,
          secrets: [],
          envSecrets: [],
        },
      }),
    )

    if (item.type !== 'create') throw new SupplierError(409, 'operation_mismatch')

    return item
  }

  async act(
    machineId: string,
    action: 'suspend' | 'resume' | 'start' | 'stop' | 'delete' | 'restore',
    key: string,
    snapshotId?: string,
  ) {
    const path = `machines/${id.parse(machineId)}`
    const result =
      action === 'delete'
        ? await this.request(path, { method: 'DELETE', key, confirm: machineId })
        : await this.request(`${path}/${action}`, {
            method: 'POST',
            key,
            body:
              action === 'restore'
                ? { snapshotId: id.parse(snapshotId), desiredState: 'stopped' }
                : undefined,
          })
    const item = operation.parse(result)

    if (item.machineId !== machineId || item.type !== action)
      throw new SupplierError(409, 'operation_mismatch')

    return item
  }

  async update(machineId: string, key: string, body: Record<string, unknown>) {
    const record = machine.parse(
      await this.request(`machines/${id.parse(machineId)}`, { method: 'PATCH', key, body }),
    )

    if (record.id !== machineId) throw new SupplierError(409, 'machine_mismatch')

    return record
  }

  async lease(machineId: string, leaseId: string, key: string, ttlSeconds: number) {
    if (ttlSeconds !== 0) z.number().int().min(30).max(3600).parse(ttlSeconds)
    const path = `machines/${id.parse(machineId)}/activity-leases/${id.max(64).parse(leaseId)}`
    const result = await this.request(path, {
      method: ttlSeconds ? 'PUT' : 'DELETE',
      key,
      body: ttlSeconds ? { ttlSeconds } : undefined,
    })

    if (!ttlSeconds) return
    const lease = z
      .object({ id, machineId: id, expiresAt: z.string().datetime({ offset: true }) })
      .parse(result)
    const remaining = Date.parse(lease.expiresAt) - Date.now()

    if (
      lease.id !== leaseId ||
      lease.machineId !== machineId ||
      remaining <= 0 ||
      remaining > ttlSeconds * 1000 + 1000
    )
      throw new SupplierError(409, 'lease_mismatch')
  }

  async exec(
    machineId: string,
    key: string,
    cmd: string,
    envs: Record<string, string> = {},
    seconds = 30,
  ) {
    const response = await this.request(`machines/${id.parse(machineId)}/exec`, {
      method: 'POST',
      key,
      body: { cmd, envs, timeoutSeconds: seconds },
      timeoutMs: seconds * 1000 + 15_000,
    })

    return z
      .object({
        exitCode: z.number(),
        stdout: z.string(),
        stderr: z.string(),
        timedOut: z.boolean().optional(),
      })
      .parse(response)
  }

  async snapshots() {
    return z.object({ snapshots: z.array(snapshot) }).parse(await this.request('snapshots'))
      .snapshots
  }

  async save(machineId: string, key: string, name: string) {
    const item = snapshot.parse(
      await this.request(`machines/${id.parse(machineId)}/snapshots`, {
        method: 'POST',
        key,
        body: { name: id.parse(name) },
      }),
    )

    if (item.sourceMachineId !== machineId || item.name !== name)
      throw new SupplierError(409, 'snapshot_mismatch')

    return item
  }

  async removeSnapshot(snapshotId: string, key: string) {
    await this.request(`snapshots/${id.parse(snapshotId)}`, {
      method: 'DELETE',
      key,
      confirm: snapshotId,
    })
  }

  async usage(machineId: string, window?: { from: Date; through: Date }) {
    const rows = await this.usageRows(window, machineId)

    return rows.find((m) => m.id === machineId)
  }

  async usageRows(window?: { from: Date; through: Date }, machineId?: string) {
    const query = new URLSearchParams({ limit: '100' })

    if (machineId !== undefined) query.set('q', id.parse(machineId))
    if (window) {
      query.set('from', window.from.toISOString())
      query.set('to', window.through.toISOString())
    }
    const rows = new Map<string, z.infer<typeof usagePage>['machines'][number]>()
    let total: number | undefined

    // Usage uses offsets, unlike the live inventory. Never accept a partial or shifting bill.
    do {
      query.set('offset', String(rows.size))
      const data = usagePage.parse(await this.request(`usage/machines?${query.toString()}`))

      total ??= data.total
      if (total !== data.total || (!data.machines.length && rows.size < total))
        throw new SupplierError(409, 'invalid_page')
      for (const item of data.machines) {
        if (rows.has(item.id) || rows.size >= total) throw new SupplierError(409, 'invalid_page')
        rows.set(item.id, item)
      }
    } while (rows.size < total)

    return [...rows.values()]
  }
}
