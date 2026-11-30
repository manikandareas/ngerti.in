import { expect, test } from 'bun:test'

import { useDb } from '@/lib/test/doubles/db'

import { health } from './health'

const stub = useDb({})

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
