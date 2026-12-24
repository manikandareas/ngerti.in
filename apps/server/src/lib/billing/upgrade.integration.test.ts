import { randomUUID } from 'node:crypto'

import { expect, spyOn, test } from 'bun:test'
import { Collection, ObjectId } from 'mongodb'

import { config } from '@/config'
import { app } from '@/index-app'
import { agentConversations } from '@/lib/agent/db/shared'
import { teamVcpuLimit } from '@/lib/agent/devices/box-instabox-limit'
import { agentDevices } from '@/lib/agent/devices/device-record'
import { closeDb, connectDb, db } from '@/lib/db'
import { createUserSession } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { assertCloudConfig } from '@/lib/instance/cloud'
import { canCreateTeam } from '@/lib/instance/policy'
import { startCloudRecovery } from '@/lib/metering/recovery'

import { prepareCloudStorage } from './storage'

const isolated =
  !config.cloud.enabled &&
  /^ngertiin_cloud_test_[a-z0-9]+$/.test(config.mongoDb) &&
  /^mongodb:\/\/127\.0\.0\.1:\d+\//.test(config.mongoUri)

test.skipIf(!isolated)(
  `V1: ${config.instance.mode} preserves existing access and billing without Cloud`,
  async () => {
    await connectDb()
    // Authentication updates the directory in the background. Let those real
    // writes finish before closing the disposable Mongo client.
    const writes = spyOn(Collection.prototype, 'updateOne')

    try {
      if (await db().listCollections().hasNext()) throw new Error('Use a new random test database')
      const now = new Date()
      const team = new ObjectId()
      const user = new ObjectId()
      const teamId = team.toHexString()
      const userId = user.toHexString()
      const deviceId = randomUUID()
      const grant = {
        teamId,
        everyone: false,
        userIds: [new ObjectId().toHexString()],
        managerIds: [],
      }

      await users().insertOne({
        _id: user,
        email: 'existing@example.invalid',
        username: 'existing',
        name: 'Test account',
        avatarURL: '',
        language: 'en',
        createdAt: now,
        updatedAt: now,
      })
      await teams().insertOne({
        _id: team,
        name: 'Existing workspace',
        ownerID: user,
        avatarUrl: '',
        contactEmails: [],
        members: [{ userId: user, role: 'ADMINISTRATOR', joinedAt: now }],
        boxVcpuLimit: 8,
        createdAt: now,
        updatedAt: now,
      })
      await agentDevices().insertOne({
        deviceId,
        userId,
        label: 'Existing device',
        platform: 'linux',
        allowLocalExec: true,
        access: [grant],
        createdAt: now,
        updatedAt: now,
      })
      await agentConversations().insertOne({
        userId,
        teamId,
        sessionId: randomUUID(),
        title: 'Existing chat',
        firstMessage: '',
        messageCount: 0,
        createdAt: now,
        lastActiveAt: now,
        runtimeId: deviceId,
      })
      const token = await createUserSession(userId)
      const headers = { authorization: `Bearer ${token}` }

      assertCloudConfig(config)
      await prepareCloudStorage()
      const stop = await startCloudRecovery()

      await stop()
      const response = await app.request('/teams', { headers })

      expect(response.status).toBe(200)
      expect(await response.json()).toMatchObject({
        teams: [{ id: teamId, billing: { activated: true, active: true } }],
      })
      expect(await canCreateTeam()).toBe(config.instance.mode === 'multi_tenant')
      expect((await app.request(`/teams/${teamId}/cloud/summary`, { headers })).status).toBe(404)
      const link = '/_workspace/cloud-download?ticket=disabled'

      expect((await app.request(link)).status).toBe(401)
      expect(
        (await app.request(link, { headers: { cookie: `ngertiin_session=${token}` } })).status,
      ).toBe(404)
      expect(await teamVcpuLimit(teamId)).toEqual({ limit: 8, own: true })
      expect((await agentDevices().findOne({ deviceId }))?.access).toEqual([grant])
      expect(
        await agentConversations().countDocuments({ userId, teamId, runtimeId: deviceId }),
      ).toBe(1)
      expect(
        await db()
          .listCollections({ name: /^cloud_/ })
          .hasNext(),
      ).toBe(false)
    } finally {
      const pending = writes.mock.results.flatMap((result) =>
        result.type === 'return' ? [result.value] : [],
      )

      writes.mockRestore()
      try {
        await Promise.all(pending)
      } finally {
        await closeDb()
      }
    }
  },
)
