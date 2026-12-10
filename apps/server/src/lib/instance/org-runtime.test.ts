import { afterEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { useDb } from '@/lib/test/doubles/db'
import { useRuntimeProviderProbe } from '@/lib/test/doubles/runtime-provider-probe'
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
          deleteOne: (q: unknown) => (deleted.push(q), Promise.resolve({})),
          findOne: () => Promise.resolve(stored),
          updateOne: (_q: unknown, u: unknown) => (updates.push(u), Promise.resolve({})),
        },
      })[name] ?? {},
  }),
})
useRuntimeProviderProbe({ probeExternalRuntimeProvider: () => Promise.resolve('pi') })
useRuntimeRegistryCredentials({ rotateRuntimeKeys: () => Promise.resolve() })

const { bindOrgRuntime } = await import('./org-runtime')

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
  expect(updates).toMatchObject([{ $set: { provider: 'pi' } }])

  stored = { _id: `org-runtime-${teamId}`, provider: 'pi' }
  updates.length = 0
  await bindOrgRuntime()
  expect(updates).toHaveLength(0)
})
