import { randomUUID } from 'node:crypto'

import { expect } from 'bun:test'

import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { cloudStore } from '@/lib/billing/records'

import { account, client, simulatedFleet } from './fixture.test-support'
import { machineHost } from './host'
import { maintainRetention } from './retention'
import { stepFleet } from './worker'

export async function join(token: string | undefined) {
  if (!token) throw new Error('No join issued')
  const { app } = await import('@/index-app')

  return app.request('/auth/devices/join', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ token, label: 'Managed', platform: 'linux' }),
  })
}

export async function setup() {
  const { member, contactId, managedOffer } = await account()
  const { teamId, userId } = member
  const { fleet, actions } = simulatedFleet()
  const owner = await client(userId, teamId)
  const other = await client(contactId, teamId)
  const current = () => cloudStore().allocations.findOne({ ...member, live: true })
  const step = async (count = 1) => {
    for (let n = 0; n < count; n++) await stepFleet(fleet)
  }
  const start = async () => {
    const row = await current()
    const result = await owner('starts', {
      source: 'manual',
      revision: managedOffer.revision,
      ...(row ? { allocationId: row._id, generation: row.generation } : {}),
    })

    expect(result.status).toBe(202)
    await step(2)
    const live = await current()

    if (!live) throw new Error('No live allocation')

    return live
  }
  const destroy = async () => {
    const row = await current()

    if (!row) return
    const payload = {
      resource: 'computer',
      computerId: row._id,
      generation: row.generation,
      confirmation: 'DELETE',
    }

    expect((await other('deletions', payload)).status).toBe(404)
    expect((await owner('deletions', payload)).status).toBe(200)
    await step(3)
    await maintainRetention()
    await step(2)
    expect(await current()).toBeNull()
  }
  const joins: string[] = []

  fleet.host = machineHost(
    {
      exec(_id, _key, _cmd, env) {
        if (!env?.NGERTIIN_JOIN_TOKEN) throw new Error('Missing join')
        joins.push(env.NGERTIIN_JOIN_TOKEN)

        return Promise.resolve({ exitCode: 0, stdout: '', stderr: '' })
      },
    },
    'https://backend.invalid',
    '1.2.3',
  )

  return { member, owner, other, actions, start, step, current, destroy, joins }
}

export async function presence(userId: string, deviceId: string, version: string) {
  const conn = randomUUID()

  await runtimePresenceStore().claim(userId, deviceId, conn, {
    conn,
    seenAt: Date.now(),
    status: {
      capabilities: ['harness', 'files'],
      cliVersion: version,
      autoInstall: false,
      agents: { pi: { cli: { installed: true, loggedIn: false }, version: 'pi 1.8.0' } },
    },
  })
}
