import { afterEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { useDb } from '@/lib/test/doubles/db'
import { useRuntimeProviderProbe } from '@/lib/test/doubles/runtime-provider-probe'
import { useRuntimeRegistry } from '@/lib/test/doubles/runtime-registry'
import { useRuntimeRegistryCredentials } from '@/lib/test/doubles/runtime-registry-credentials'

const team = { _id: new ObjectId(), ownerID: new ObjectId(), members: [] }
const teamId = team._id.toHexString()
let stored: Record<string, unknown> | null
const deleted: unknown[] = []
const updates: unknown[] = []

useDb({
  db: () => ({
    collection: (name: string) =>
      ({
        teams: { findOne: () => Promise.resolve(team) },
        claude_code_runtimes: {
          deleteOne: (q: unknown) => {
            deleted.push(q)

            return Promise.resolve({})
          },
          findOne: () => Promise.resolve(stored),
          find: (q: { url?: string }) => ({
            toArray: () =>
              Promise.resolve(
                q.url === 'ws://runtime.ngertiin.svc:8080/acp' ? [{ _id: 'old', teamId }] : [],
              ),
          }),
          updateOne: (_q: unknown, u: unknown) => {
            updates.push(u)

            return Promise.resolve({})
          },
        },
      })[name] ?? {},
  }),
})
let probed: string | null = 'pi'

useRuntimeProviderProbe({ probeExternalRuntimeProvider: () => Promise.resolve(probed) })
useRuntimeRegistryCredentials({ rotateRuntimeKeys: () => Promise.resolve() })
const removed: unknown[] = []

useRuntimeRegistry({
  resolveTeamRuntimeEndpoints: async () => [],
  removeTeamRuntime: (t: string, id: string) => {
    removed.push([t, id])

    return Promise.resolve(true)
  },
})

const { bindOrgRuntime, retireSingleOwnerRuntimes } = await import('./org-runtime')

afterEach(() => {
  config.instance.mode = 'multi_tenant'
  deleted.length = 0
  updates.length = 0
})

test('an existing org runtime drops the legacy id and follows the image agent', async () => {
  config.instance.mode = 'single_org'
  config.instance.primaryTeamId = teamId
  config.orgRuntime.url = 'http://org-runtime.ngertiin.svc:8080'
  config.orgRuntime.authKey = 'k'.repeat(32)
  stored = { _id: `org-runtime-${teamId}`, provider: 'codex' }

  expect(await bindOrgRuntime()).toBe(true)
  expect(deleted).toEqual([{ _id: `org-runtime:${teamId}`, teamId }])
  expect(updates).toMatchObject([
    { $set: { provider: 'pi', url: 'ws://org-runtime.ngertiin.svc:8080/acp' } },
  ])

  stored = {
    _id: `org-runtime-${teamId}`,
    provider: 'pi',
    url: 'ws://org-runtime.ngertiin.svc:8080/acp',
  }
  updates.length = 0
  await bindOrgRuntime()
  expect(updates).toHaveLength(0)

  // A runtime restarting with the backend has not answered yet: try again later.
  probed = null
  expect(await bindOrgRuntime()).toBe(false)
  probed = 'pi'

  // Moved to a second host: turns follow NGERTIIN_ORG_RUNTIME_URL.
  config.orgRuntime.url = 'https://runtime.example.com'
  await bindOrgRuntime()
  expect(updates).toMatchObject([{ $set: { url: 'wss://runtime.example.com/acp' } }])
})

test('removes runtimes registered against the retired single-owner service', async () => {
  await retireSingleOwnerRuntimes()
  expect(removed).toEqual([[teamId, 'old']])
})
