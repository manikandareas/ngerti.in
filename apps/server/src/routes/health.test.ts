import { afterEach, expect, test } from 'bun:test'

import { config } from '@/config'
import { useDb } from '@/lib/test/doubles/db'

import { health, setOrgRuntimeProbeForTest } from './health'

const stub = useDb({})
const originalOrgRuntime = { ...config.orgRuntime }

afterEach(() => {
  config.orgRuntime.url = originalOrgRuntime.url
  config.orgRuntime.required = originalOrgRuntime.required
  setOrgRuntimeProbeForTest(null)
})

test('readiness rejects a standalone MongoDB that cannot run transactions', async () => {
  stub({ db: () => ({ command: async () => ({ isWritablePrimary: true }) }) })

  const response = await health.request('/ready')

  expect(response.status).toBe(503)
  expect(await response.json()).toEqual({ status: 'db_replica_set_required' })
})

test('readiness accepts a writable replica set or sharded cluster', async () => {
  for (const hello of [{ setName: 'rs0' }, { msg: 'isdbgrid' }]) {
    stub({ db: () => ({ command: async () => ({ ...hello, isWritablePrimary: true }) }) })

    const response = await health.request('/ready')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ok' })
  }
})

test('readiness rejects a replica that is temporarily not writable', async () => {
  stub({ db: () => ({ command: async () => ({ setName: 'rs0', isWritablePrimary: false }) }) })

  const response = await health.request('/ready')

  expect(response.status).toBe(503)
  expect(await response.json()).toEqual({ status: 'db_unavailable' })
})

test('readiness reports orgRuntime status when NGERTIIN_ORG_RUNTIME_URL is configured', async () => {
  stub({ db: () => ({ command: async () => ({ setName: 'rs0', isWritablePrimary: true }) }) })
  config.orgRuntime.url = 'http://org-runtime.ngertiin.svc:8080'
  config.orgRuntime.required = false
  setOrgRuntimeProbeForTest(async () => true)

  const readyRes = await health.request('/ready')

  expect(readyRes.status).toBe(200)
  expect(await readyRes.json()).toEqual({ status: 'ok', orgRuntime: { status: 'ready' } })

  setOrgRuntimeProbeForTest(async () => false)
  const degradedRes = await health.request('/ready')

  expect(degradedRes.status).toBe(200)
  expect(await degradedRes.json()).toEqual({ status: 'ok', orgRuntime: { status: 'unavailable' } })

  config.orgRuntime.required = true
  const failedRes = await health.request('/ready')

  expect(failedRes.status).toBe(503)
  expect(await failedRes.json()).toEqual({
    status: 'org_runtime_unavailable',
    orgRuntime: { status: 'unavailable' },
  })
})
