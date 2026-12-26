import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { strFromU8, unzipSync } from 'fflate'
import { ObjectId } from 'mongodb'

import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { agentDevices } from '@/lib/agent/devices/device-record'
import { hashDeviceSecret } from '@/lib/agent/devices/join-tokens'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { holderChannel, streamChannel } from '@/lib/agent/devices/local-runtime/protocol'
import { findAgentDeviceByCredentialHash } from '@/lib/agent/devices/store'
import { flushDirectoryWrites } from '@/lib/agent/directory'
import { cloudStore } from '@/lib/billing/records'
import { mintRuntimeSkillsToken } from '@/lib/claude-code-preview/runtime-skills-token'
import { startFixture } from '@/lib/cloud-admin/fixture.test-support'
import { closeDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { join, presence, setup } from './access.test-support'
import { account, client, isolated } from './fixture.test-support'

import type { HolderMessage } from '@/lib/agent/devices/local-runtime/protocol'

const integration = test.skipIf(!isolated)

beforeAll(async () => {
  if (isolated) await startFixture()
})
afterAll(async () => {
  if (!isolated) return
  await flushDirectoryWrites(5_000)
  await closeDb()
})

integration(
  'V2/V5: the Pi skill sync needs a current actor even for the shared bundle',
  async () => {
    const {
      member: { teamId, userId },
    } = await account()
    const { app } = await import('@/index-app')
    const get = (token: string, query = '') =>
      app.request(`/internal/claude-code-runtime-skills/${teamId}${query}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
    const token = mintRuntimeSkillsToken(teamId, userId)
    const guest = mintRuntimeSkillsToken(teamId, undefined, Date.now(), userId)
    const path = { _id: new ObjectId(teamId), 'members.userId': new ObjectId(userId) }

    expect((await get(token)).status).toBe(200)
    expect((await get(mintRuntimeSkillsToken(teamId))).status).toBe(403)
    expect(await (await get(guest, '?scope=personal')).json()).toMatchObject({
      scope: 'personal',
      files: [],
    })
    await teams().updateOne(path, { $set: { 'members.$.deletedAt': new Date() } })
    expect((await get(token)).status).toBe(403)
    expect((await get(guest)).status).toBe(403)
    await teams().updateOne(path, {
      $unset: { 'members.$.deletedAt': '' },
      $set: { 'members.$.joinedAt': new Date() },
    })
    expect((await get(token)).status).toBe(403)
    expect((await get(mintRuntimeSkillsToken(teamId, userId))).status).toBe(200)
  },
)

integration(
  'V6: each private generation joins once, needs its pinned runtime and loses access at pause intent',
  async () => {
    const { member, owner, start, step, current, destroy, joins } = await setup()
    const { userId } = member
    const row = await start()

    expect(joins).toHaveLength(1)
    const joined = await join(joins[0])

    expect(joined.status).toBe(201)
    const { credential, deviceId } = (await joined.json()) as {
      credential: string
      deviceId: string
    }

    expect(deviceId).toBe(row.deviceId)
    expect((await join(joins[0])).status).toBe(401)
    const resolve = () => findAgentDeviceByCredentialHash(hashDeviceSecret(credential))

    expect((await resolve())?.box?.managed?.generation).toBe(row.generation)
    await presence(userId, deviceId, 'old')
    await step()
    expect((await current())?.state).toBe('provisioning')
    await presence(userId, deviceId, '1.2.3')
    await step()
    expect((await current())?.state).toBe('ready')
    expect(
      (
        await owner(`computers/${row._id}/pause`, {
          generation: row.generation,
          confirm: true,
        })
      ).status,
    ).toBe(202)
    expect(await resolve()).toBeNull()
    await step(2)
    const next = await start()

    expect(next.deviceId).toBe(deviceId)
    expect(next.generation).toBeGreaterThan(row.generation)
    expect(await resolve()).toBeNull()
    expect(joins).toHaveLength(2)
    await destroy()
    expect((await join(joins[1])).status).toBe(401)
    expect(await agentDevices().findOne({ userId, deviceId })).toBeNull()
  },
)

integration(
  'V6/V12: workspace documents require an existing ready generation and an unchanged manifest',
  async () => {
    const { member, owner, other, start, step, destroy, joins, actions, current } = await setup()
    const row = await start()
    const input = { scope: 'private_workspace', computerId: row._id, generation: row.generation }

    expect((await owner('exports', input)).status).toBe(404)
    const joined = await join(joins[0])

    expect(joined.status).toBe(201)
    await presence(member.userId, row.deviceId, '1.2.3')
    await step()
    const before = await current()

    expect(before?.state).toBe('ready')
    const count = actions.length
    const bus = tunnelBus()
    let tag = 'a'.repeat(64)
    const requested: string[] = []
    const close = await bus.subscribe(holderChannel(member.userId, row.deviceId), (raw) => {
      const message = JSON.parse(raw) as HolderMessage

      if (message.t === 'open') {
        if (
          message.actorId !== member.userId ||
          message.teamId !== member.teamId ||
          message.purpose !== 'file'
        )
          return
        void bus.publish(streamChannel(message.s), JSON.stringify({ t: 'opened' }))
      }
      if (message.t !== 'data') return
      const { action } = JSON.parse(message.d) as { action: string }

      requested.push(action)
      const result =
        action === 'exportIndex'
          ? { files: [{ path: 'Reports/sales.csv', size: 2, tag }], omitted: 0 }
          : { data: 'NDc=' }

      void bus.publish(
        streamChannel(message.s),
        JSON.stringify({ t: 'data', d: JSON.stringify(result) }),
      )
    })

    try {
      expect((await other('exports', input)).status).toBe(404)
      expect((await owner('exports', { ...input, generation: row.generation + 1 })).status).toBe(
        404,
      )
      expect(requested).toEqual([])
      const prepared = await owner('exports', input)

      expect(prepared.status).toBe(200)
      const data = (await prepared.json()) as { id: string }

      expect(data).toMatchObject({ conversations: 0, files: 1, bytes: 2 })
      const path = `exports/${data.id}/download`
      const response = await owner(path)

      expect(response.status).toBe(200)
      const zip = unzipSync(new Uint8Array(await response.arrayBuffer()))

      expect(strFromU8(zip['workspace/Reports/sales.csv'] ?? new Uint8Array())).toBe('47')
      expect(requested).toEqual(['exportIndex', 'exportIndex', 'exportChunk'])
      tag = 'b'.repeat(64)
      expect((await owner(path)).ok).toBe(false)
      expect(requested).toHaveLength(4)
      expect(actions).toHaveLength(count)
      expect((await current())?.idleUntil).toEqual(before?.idleUntil)
      await owner(`computers/${row._id}/pause`, { generation: row.generation, confirm: true })
      expect((await owner(path)).status).toBe(404)
      expect(requested).toHaveLength(4)
    } finally {
      close()
      await destroy()
    }
  },
)

integration(
  'V6: a delayed join is refused before cleanup even if its token has not expired',
  async () => {
    const { start, current, destroy, joins } = await setup()
    const row = await start()

    await cloudStore().allocations.updateOne(
      { _id: row._id },
      { $set: { deadline: new Date(Date.now() - 1) } },
    )
    expect((await join(joins[0])).status).toBe(401)
    expect((await current())?.joinedAtProvider).toBeUndefined()
    await destroy()
  },
)

integration(
  'V6/V12: a private ZIP is scoped to this sign-in and revoked by replacement and deletion',
  async () => {
    const { member, owner, other, actions, start, destroy } = await setup()
    const { userId, teamId } = member
    const second = await client(userId, teamId)
    const now = new Date()

    for (const [title, shared] of [
      ['Private CSV', false],
      ['Shared result', true],
    ] as const) {
      const sessionId = randomUUID()

      await agentConversations().insertOne({
        ...member,
        sessionId,
        title,
        firstMessage: title,
        createdAt: now,
        lastActiveAt: now,
        messageCount: 1,
        generalAccess: 'none',
        ...(shared ? { participantIds: [userId, randomUUID()] } : {}),
      })
      await agentMessages().insertOne({
        userId,
        sessionId,
        messageId: randomUUID(),
        role: 'user',
        index: 0,
        createdAt: now,
        updatedAt: now,
        parts: [{ type: 'text', text: shared ? 'Private to another group' : 'Total 47' }],
      })
    }
    const prepare = async (key: string) => {
      const response = await owner('exports', { scope: 'private_conversations' }, key)

      expect(response.status).toBe(200)
      const { id, conversations } = (await response.json()) as { id: string; conversations: number }

      expect(conversations).toBe(1)

      return `exports/${id}/download`
    }
    const key = randomUUID()
    const link = await prepare(key)

    expect(await prepare(key)).toBe(link)
    expect((await second(link)).status).toBe(404)
    expect((await other(link)).status).toBe(404)
    const response = await owner(link)

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('application/zip')
    expect(response.headers.get('cache-control')).toContain('no-store')
    const files = unzipSync(new Uint8Array(await response.arrayBuffer()))

    expect(files['export.json']).toBeDefined()
    const text = Object.values(files)
      .map((file) => strFromU8(file))
      .join(' ')

    expect(text).toContain('Total 47')
    expect(text).not.toContain('Private to another group')
    const partial = (await owner(link)).body?.getReader()

    if (!partial) throw new Error('Missing export stream')
    expect((await partial.read()).done).toBe(false)
    const fresh = await prepare(randomUUID())
    const finish = async () => {
      while (!(await partial.read()).done) {
        // Drain any data frames queued before the grant was replaced.
      }
    }

    await expect(finish()).rejects.toThrow()
    expect((await owner(link)).status).toBe(404)
    expect(actions).toHaveLength(0)
    await start()
    await destroy()
    expect((await owner(fresh)).status).toBe(404)
  },
)
