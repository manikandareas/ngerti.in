import { expect, test } from 'bun:test'

import { InstaBox, PILOT_SIZE } from './instabox'
import { confirmRestoredDisk, restoreStoppedDisk } from './restore-disk'

const machineId = 'vm-test'
const workspace = 'org-test'
const template = { id: 'base', version: '1', digest: `sha256:${'a'.repeat(64)}` }
const initial = {
  id: machineId,
  orgId: workspace,
  createdAt: '2026-01-02T00:00:00Z',
  state: 'stopped',
  desiredState: 'stopped',
  spec: PILOT_SIZE,
  template,
  storage: { mountPath: '/data', persistent: true, sizeGiB: 20, synced: true, snapshotSeq: 5 },
  runtime: { ready: false },
  maxRunMinutes: 10,
  metadata: { ngertiinProbe: 'tag' },
  vault: false,
}
const snapshot = {
  id: 'sn-test',
  name: 'save-test',
  status: 'ready',
  orgId: workspace,
  template,
  sourceMachineId: machineId,
  sourceSnapshotSeq: 5,
  dataSizeBytes: 20 * 1024 ** 3,
}
const operation = { id: 'op-test', machineId, type: 'create', state: 'succeeded' }
const target = {
  machineId,
  workspace,
  templateDigest: template.digest,
  snapshotId: snapshot.id,
  snapshotSeq: 5,
  spec: PILOT_SIZE,
  allocation: 'tag',
  tag: 'ngertiinProbe' as const,
}

function fixture(...replies: unknown[]) {
  const requests: Request[] = []
  const api = new InstaBox('fixture', (url, init) => {
    if (!replies.length) throw new Error('Unexpected request')
    const request = new Request(url, init)

    requests.push(request)
    const result = replies.shift()

    if (result instanceof Error) return Promise.reject(result)

    return Promise.resolve(result instanceof Response ? result : Response.json(result))
  })

  return { api, requests }
}

test('a restarted client sends the durable key, declines redirects and never attaches vault secrets', async () => {
  const { api, requests } = fixture(operation)
  const body = { ...PILOT_SIZE, vault: true, secrets: ['discard'], envSecrets: ['discard'] }

  await api.create('durable', body)
  const retry = fixture(operation)

  await retry.api.create('durable', body)
  for (const request of [...requests, ...retry.requests]) {
    expect(request.url).toBe('https://api.instabox.sh/v1/machines')
    expect(request.method).toBe('POST')
    expect(request.redirect).toBe('error')
    expect(request.headers.get('Idempotency-Key')).toBe('durable')
    expect(request.headers.get('X-API-Key')).toBe('fixture')
    expect(await request.json()).toEqual({
      ...PILOT_SIZE,
      vault: false,
      secrets: [],
      envSecrets: [],
    })
  }
})

test('prepaid reads require the matching workspace and complete billing evidence', async () => {
  const cost = {
    periodStart: '2026-01-01T00:00:00Z',
    periodEnd: '2026-02-01T00:00:00Z',
    ratedUntil: '2026-01-02T00:00:00Z',
    costUSD: 0.15,
    creditRemainingUSD: 4.85,
    overageUSD: 0,
    starts: { nextStartUSD: 0 },
  }
  const org = { id: workspace, limits: { spendCapUSD: 0 }, usage: cost }
  const { api, requests } = fixture(
    org,
    { ...org, id: 'another' },
    { ...org, usage: { ...cost, creditRemainingUSD: null } },
    { ...org, limits: { spendCapUSD: 100 } },
    { ...org, limits: {} },
  )

  expect(await api.prepaidUsage(workspace)).toEqual(cost)
  for (let i = 0; i < 4; i++) await expect(api.prepaidUsage(workspace)).rejects.toThrow()
  expect(
    requests.every(
      (r) => r.url === 'https://api.instabox.sh/v1/orgs/org-test' && r.method === 'GET',
    ),
  ).toBe(true)
})

test('a lost or declined order is never retried in the transport', async () => {
  const lost = fixture(new Error('missing receipt'))

  await expect(lost.api.create('order-one', {})).rejects.toThrow('missing receipt')
  expect(lost.requests).toHaveLength(1)
  const deny = fixture(
    Response.json({ error: { code: 'card_required', message: 'private' } }, { status: 403 }),
  )

  await expect(deny.api.create('order-two', {})).rejects.toMatchObject({
    code: 'card_required',
    status: 403,
    message: 'Computer supplier request failed',
  })
  expect(deny.requests).toHaveLength(1)
})

test('machine and snapshot deletion use their own confirmation header and durable key', async () => {
  const { api, requests } = fixture(
    { ...operation, type: 'delete' },
    new Response(null, { status: 204 }),
  )

  await api.act(machineId, 'delete', 'delete-vm')
  await api.removeSnapshot(snapshot.id, 'delete-snapshot')
  expect(
    requests.map((r) => [
      r.method,
      r.headers.get('X-Confirm-Delete'),
      r.headers.get('Idempotency-Key'),
    ]),
  ).toEqual([
    ['DELETE', machineId, 'delete-vm'],
    ['DELETE', snapshot.id, 'delete-snapshot'],
  ])
})

test('mismatched receipts cannot advance a lifecycle or change its owner', async () => {
  const { api } = fixture(
    { ...operation, type: 'start' },
    { ...operation, type: 'suspend', machineId: 'another' },
    operation,
    initial,
    { ...snapshot, sourceMachineId: 'another' },
  )

  await expect(api.create('create', {})).rejects.toMatchObject({ code: 'operation_mismatch' })
  await expect(api.act(machineId, 'suspend', 'pause')).rejects.toMatchObject({
    code: 'operation_mismatch',
  })
  await expect(api.operation('other')).rejects.toMatchObject({ code: 'operation_mismatch' })
  await expect(api.read('other')).rejects.toMatchObject({ code: 'machine_mismatch' })
  await expect(api.save(machineId, 'key', snapshot.name)).rejects.toMatchObject({
    code: 'snapshot_mismatch',
  })
})

test('an activity lease must match both identities and the requested lifetime', async () => {
  const lease = { machineId, id: 'job', expiresAt: new Date(Date.now() + 59_000).toISOString() }
  const { api, requests } = fixture(
    lease,
    { ...lease, id: 'other' },
    { ...lease, machineId: 'another' },
    { ...lease, expiresAt: '1970-01-01T00:00:00Z' },
    { ...lease, expiresAt: new Date(Date.now() + 3600000).toISOString() },
    new Response(null, { status: 204 }),
  )

  await api.lease(machineId, 'job', 'a', 60)
  for (const key of ['b', 'c', 'd', 'e']) {
    await expect(api.lease(machineId, 'job', key, 60)).rejects.toMatchObject({
      code: 'lease_mismatch',
    })
  }
  await api.lease(machineId, 'job', 'f', 0)
  expect(requests.at(-1)?.method).toBe('DELETE')
  await expect(api.lease(machineId, 'job', 'g', 15)).rejects.toThrow()
  await expect(api.lease(machineId, 'x'.repeat(65), 'h', 60)).rejects.toThrow()
  expect(requests).toHaveLength(6)
})

test('inventory follows cursors once and fails closed on a pagination cycle', async () => {
  const pages = ['1/next', '2', '1/next'].map((nextCursor) => ({ machines: [initial], nextCursor }))
  const { api, requests } = fixture(...pages)

  await expect(api.list()).rejects.toMatchObject({ code: 'invalid_page' })
  expect(requests.at(1)?.url).toEndWith('cursor=1%2Fnext')
  expect(requests.every((request) => request.method === 'GET')).toBe(true)
  expect(requests).toHaveLength(3)
})

test('V11: usage includes deleted machines across offsets and rejects incomplete statements', async () => {
  const row = {
    id: machineId,
    free: false,
    runningSeconds: 3,
    vcpuSeconds: 6,
    memGiBSeconds: 12,
    diskGiBSeconds: 60,
    egressBytes: 0,
    computeUSD: 0.000014,
    diskUSD: 0,
    egressUSD: 0,
    deletedAt: '2026-01-02T00:00:00Z',
  }
  const first = { total: 2, machines: [{ ...row, id: 'vm-test-other' }] }
  const { api, requests } = fixture(first, { total: 2, machines: [row] })
  const window = { from: new Date('2026-01-01'), through: new Date('2026-01-03') }

  expect(await api.usage(machineId, window)).toEqual(row)
  const query = new URL(requests[1]!.url).searchParams

  expect(query.get('offset')).toBe('1')
  expect(query.get('q')).toBe(machineId)
  expect(query.get('to')).toBe(window.through.toISOString())
  for (const invalid of [first, { total: 2, machines: [] }, { total: 3, machines: [row] }])
    await expect(fixture(first, invalid).api.usageRows(window)).rejects.toMatchObject({
      code: 'invalid_page',
    })
})

test('a cold rollback observes the same stopped disk and never starts the runtime', async () => {
  const result = { ...operation, type: 'restore' }
  const source = { snapshots: [snapshot] }
  const { api, requests } = fixture(initial, source, result, result, source, {
    ...initial,
    snapshot,
  })

  const order = await restoreStoppedDisk(api, target, 'restore-test')
  const restored = await confirmRestoredDisk(api, target, order.id)

  expect(restored.state).toBe('stopped')
  expect(requests.map((r) => r.method)).toEqual(['GET', 'GET', 'POST', 'GET', 'GET', 'GET'])
  expect(await requests.at(2)?.json()).toEqual({ snapshotId: snapshot.id, desiredState: 'stopped' })
})

test('a snapshot from another disk or an unsynced source is refused before any mutation', async () => {
  const other = fixture(initial, { snapshots: [{ ...snapshot, sourceMachineId: 'other' }] })
  const dirty = fixture({ ...initial, storage: { ...initial.storage, synced: false } })

  for (const { api, requests } of [other, dirty]) {
    await expect(restoreStoppedDisk(api, target, 'restore-test')).rejects.toMatchObject({
      code: 'restore_unconfirmed',
    })
    expect(requests.every((r) => r.method === 'GET')).toBe(true)
  }
})
