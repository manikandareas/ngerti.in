import { expect, setSystemTime, test } from 'bun:test'

import { InstaBox, PILOT_SIZE } from './instabox'
import { qualify } from './qualification'
import { FREE_SIZE, MINUTE } from './qualification-policy'

import type { Machine } from './instabox'

const template = { id: 'agent-browser', version: '1', digest: `sha256:${'a'.repeat(64)}` }
const common = {
  approval: 'owner-1',
  workspace: 'test',
  approvedUntil: new Date(Date.now() + 60 * MINUTE).toISOString(),
  isolated: true,
  syntheticOnly: true,
  maximumCents: 100,
  quotedMaximumCents: 15,
  templateDigest: template.digest,
}
const free = {
  ...common,
  mode: 'free-capability',
  maximumCents: 0,
  quotedMaximumCents: 0,
  templateVersion: template.version,
}
const pilot = { ...common, mode: 'pilot', snapshot: 'sn-base' }
const machineId = 'fixture'
const vm = (metadata: Record<string, string>): Machine => ({
  id: machineId,
  orgId: common.workspace,
  template,
  metadata,
  state: 'stopped',
  desiredState: 'stopped',
  createdAt: new Date().toISOString(),
  spec: PILOT_SIZE,
  storage: { persistent: true, mountPath: '/data', sizeGiB: 20, synced: true, snapshotSeq: 7 },
  runtime: { ready: true },
  maxRunMinutes: 15,
  deleteAt: new Date(Date.now() + 30 * MINUTE).toISOString(),
  vault: false,
  networkPolicy: { outbound: 'restricted', allowDomains: [] },
  snapshot: { id: pilot.snapshot },
})
const baseline = {
  id: pilot.snapshot,
  name: 'base',
  template,
  status: 'ready',
  sourceMachineId: 'clean',
  orgId: common.workspace,
}
const orgs = [{ id: common.workspace, tier: 'pro', allowedSpecs: [PILOT_SIZE] }]

type Fields = Record<string, unknown>
const offline = (handle: (url: string, request: Request) => unknown) => {
  const writes: string[] = []
  const logs: Fields[] = []
  const api = new InstaBox('fixture', (url, init) => {
    const req = new Request(url, init)
    const path = new URL(url).pathname.slice(4)

    if (req.method !== 'GET') {
      const key = req.headers.get('Idempotency-Key')

      expect(logs.some((l) => l.key === key)).toBe(true)
      writes.push(`${req.method} ${path}`)
    }

    return Promise.resolve(handle(path, req)).then((v) =>
      v instanceof Response ? v : Response.json(v),
    )
  })

  return {
    writes,
    logs,
    run: (input: unknown) =>
      qualify(api, input, '// local fixture', (step, detail) => logs.push({ step, ...detail })),
  }
}

test('no unapproved amount, tier change or substitute size gets an order', async () => {
  const wrong = offline(() => ({ orgs: [{ ...orgs[0], allowedSpecs: [FREE_SIZE] }] }))

  await expect(wrong.run({ ...pilot, maximumCents: 0, quotedMaximumCents: 0 })).rejects.toThrow()
  await expect(wrong.run({ ...free, quotedMaximumCents: 1 })).rejects.toMatchObject({
    code: 'quote_exceeds_approval',
  })
  await expect(wrong.run({ ...pilot, maximumCents: 101 })).rejects.toThrow()
  await expect(wrong.run({ ...pilot, maximumCents: 10 })).rejects.toMatchObject({
    code: 'quote_exceeds_approval',
  })
  await expect(wrong.run(free)).rejects.toMatchObject({ code: 'tier_mismatch' })
  await expect(wrong.run(pilot)).rejects.toMatchObject({ code: 'size_unavailable' })
  expect(wrong.writes).toEqual([])
})

test('a Free refusal makes one stopped, time-bounded request and confirms inventory', async () => {
  const dry = offline(async (path, request) => {
    if (path === 'orgs') return { orgs: [{ ...orgs[0], tier: 'free', allowedSpecs: [FREE_SIZE] }] }
    if (path === 'snapshots') return { snapshots: [] }
    if (path === 'machines' && request.method === 'POST') {
      expect(await request.json()).toMatchObject({
        ...FREE_SIZE,
        vault: false,
        secrets: [],
        envSecrets: [],
        desiredState: 'stopped',
        archiveSeconds: 1500,
        deleteAfterSeconds: 1800,
      })

      return Response.json({ error: { code: 'card_required' } }, { status: 403 })
    }

    return { machines: [] }
  })

  await expect(dry.run(free)).rejects.toMatchObject({ status: 403, code: 'card_required' })
  expect(dry.writes).toEqual(['POST machines'])
  expect(dry.logs.at(-1)).toMatchObject({ step: 'inventory', machines: 0, snapshots: 0 })
})

type Failure = 'deadline' | 'lost' | 'foreign' | 'limit' | 'pending'
function supplier(failure?: Failure) {
  let machine: Machine | undefined
  let saved: Fields | undefined
  let last = { machineId, type: 'create', id: 'op-1', state: 'succeeded' }
  const transition = (type: string) => {
    if (!machine) throw new Error('Missing Computer')
    last = { ...last, type, id: `op-${type}` }
    if (type === 'delete') machine = undefined
    else {
      const states: Record<string, string> = {
        start: 'running',
        resume: 'running',
        stop: 'stopped',
        suspend: 'suspended',
        restore: 'stopped',
      }

      machine.state = states[type] ?? 'unknown'
      machine.desiredState = machine.state
      if (type === 'restore') {
        machine.snapshot = { id: 'sn-saved' }
        machine.maxRunMinutes = 120
      }
    }

    return last
  }

  async function create(req: Request) {
    const input = (await req.json()) as { metadata: Record<string, string> }

    expect(input).toMatchObject({
      ...PILOT_SIZE,
      snapshotId: pilot.snapshot,
      maxRunMinutes: 15,
      desiredState: 'stopped',
      deleteAfterSeconds: 1800,
    })
    machine = vm(input.metadata)
    if (failure === 'deadline') machine.deleteAt = null
    if (failure === 'foreign') machine.metadata = { ngertiinProbe: 'other' }
    if (failure === 'lost') throw new Error('lost order receipt')

    return last
  }
  async function actions(path: string, request: Request) {
    if (path.endsWith('/snapshots')) {
      const { name } = (await request.json()) as { name: string }

      saved = {
        ...baseline,
        sourceMachineId: machineId,
        name,
        id: 'sn-saved',
        sourceSnapshotSeq: 7,
        dataSizeBytes: 20 * 1024 ** 3,
      }

      return saved
    }
    if (path.includes('/activity-leases/'))
      return {
        id: path.split('/').at(-1),
        machineId,
        expiresAt: new Date(Date.now() + 119000).toISOString(),
      }
    if (path.endsWith('/exec')) return { exitCode: 0, stdout: '', stderr: '' }

    return transition(path.split('/').at(-1) ?? 'unknown')
  }

  return offline(async (path, req) => {
    if (path === 'orgs') return { orgs }
    if (path === 'snapshots') {
      if (saved && failure === 'pending') {
        setSystemTime(Date.now() + 3 * MINUTE)

        return { snapshots: [baseline, { ...saved, status: 'pending' }] }
      }

      return { snapshots: saved ? [baseline, saved] : [baseline] }
    }
    if (path === 'machines')
      return req.method === 'POST' ? create(req) : { machines: machine ? [machine] : [] }
    if (path === 'snapshots/sn-saved') {
      saved = undefined

      return new Response(null, { status: 204 })
    }
    if (path === `machines/${machineId}` && req.method === 'PATCH' && machine) {
      const stopped = machine

      expect(stopped.state).toBe('stopped')
      expect(await req.json()).toEqual({ maxRunMinutes: 15 })
      if (failure !== 'limit') stopped.maxRunMinutes = 15

      return stopped
    }
    if (path === `machines/${machineId}`)
      return req.method === 'GET' ? machine : transition('delete')
    if (path === `operations/${last.id}`) return last
    if (path === 'usage/machines') return { total: 0, machines: [] }

    return actions(path, req)
  })
}

test('missing automatic deletion or a lost receipt cleans up only the known order', async () => {
  for (const reason of ['deadline', 'lost'] as const) {
    const trial = supplier(reason)

    await expect(trial.run(pilot)).rejects.toThrow()
    expect(trial.writes).toEqual(['POST machines', 'DELETE machines/fixture'])
  }
  const foreign = supplier('foreign')

  await expect(foreign.run(pilot)).rejects.toMatchObject({ code: 'cleanup_pending' })
  expect(foreign.writes).toEqual(['POST machines'])
})

test('a pending checkpoint at the deadline stops the trial and cleans up both resources', async () => {
  const trial = supplier('pending')

  try {
    await expect(trial.run(pilot)).rejects.toMatchObject({ code: 'snapshot_timeout' })
    expect(trial.writes.slice(-2)).toEqual(['DELETE machines/fixture', 'DELETE snapshots/sn-saved'])
    expect(trial.writes).not.toContain('POST machines/fixture/restore')
  } finally {
    setSystemTime()
  }
})

test('a restored disk cannot start if the supplier ignores the requested runtime limit', async () => {
  const trial = supplier('limit')

  await expect(trial.run(pilot)).rejects.toMatchObject({ code: 'runtime_limit' })
  expect(trial.writes.slice(-3)).toEqual([
    'PATCH machines/fixture',
    'DELETE machines/fixture',
    'DELETE snapshots/sn-saved',
  ])
})

test('the complete disposable pilot records intents, restores while stopped and removes its own resources', async () => {
  const { run, writes, logs } = supplier()

  await run(pilot)
  const keys = logs.flatMap((l) => (typeof l.key === 'string' ? [l.key] : []))

  expect(new Set(keys).size).toBe(writes.length)
  expect(writes.filter((p) => p === 'POST machines')).toHaveLength(1)
  expect(writes.slice(-2)).toEqual(['DELETE machines/fixture', 'DELETE snapshots/sn-saved'])
  expect(logs).toContainEqual({ step: 'tool_completed', label: 'verify_restore' })
  expect(logs).toContainEqual({ step: 'inventory', machines: 0, snapshots: 0 })
})
