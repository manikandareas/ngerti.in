import { expect, test } from 'bun:test'
import { useDb } from '@/lib/test/doubles/db'
import { reconcileDockerStarts } from './box-docker'
import { setupAgentDeviceIndexes } from './device-record'
import type { DockerProxyClient } from '@/lib/agent/sandboxes/docker-client'

const installDb = useDb({})

test('self-service reservations are unique across workers and leave legacy records alone', async () => {
  const indexes: unknown[] = []
  installDb({
    db: () =>
      ({
        collection: () => ({
          createIndex: (keys: unknown, options: unknown) => indexes.push({ keys, options }),
        }),
      }) as never,
  })
  await setupAgentDeviceIndexes()
  expect(indexes).toContainEqual({
    keys: { 'box.teamId': 1, 'box.createdBy': 1 },
    options: {
      partialFilterExpression: { 'box.selfServe': true },
      name: 'docker_member_slot',
      unique: true,
    },
  })
})

test('cleanup rechecks the claim, removes only unfinished resources and releases the slot last', async () => {
  const events: string[] = []
  const row = { userId: 'u', deviceId: 'orphan', box: { provider: 'docker', sandboxId: 'new' } }
  installDb({
    db: () =>
      ({
        collection: () => ({
          find: () => ({ limit: () => ({ toArray: () => [row, { ...row, deviceId: 'late' }] }) }),
          findOneAndUpdate: (filter: Record<string, unknown>) => {
            expect(filter.credentialHash).toEqual({ $exists: false })
            expect(filter.lastSeenAt).toEqual({ $exists: false })
            return filter.deviceId === 'late' ? null : row
          },
          deleteMany: ({ deviceId }: { deviceId: string }) => events.push('token ' + deviceId),
          deleteOne: ({ deviceId }: { deviceId: string }) => events.push('slot ' + deviceId),
        }),
      }) as never,
  })
  await reconcileDockerStarts(Date.now(), {
    removeContainer: (name: string) => events.push('container ' + name),
    removeVolume: (name: string) => events.push('volume ' + name),
  } as unknown as DockerProxyClient)
  expect(events).toEqual(['token orphan', 'container new', 'volume new-home', 'slot orphan'])
})
