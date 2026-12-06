import { afterEach, describe, expect, test } from 'bun:test'

import { byosIntegrationsConfig } from './byos-integrations'

const keys = ['NODE_ENV', 'OUTBOUND_ALLOW_PRIVATE_HOSTS', 'GITLAB_ALLOW_PRIVATE_HOSTS'] as const
const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]))

afterEach(() => {
  for (const key of keys) {
    const value = previous[key]

    if (value === undefined) Reflect.deleteProperty(process.env, key)
    else process.env[key] = value
  }
})

describe('outbound private-host escape hatch', () => {
  test('is allowed only outside production', () => {
    process.env.NODE_ENV = 'development'
    process.env.OUTBOUND_ALLOW_PRIVATE_HOSTS = 'true'

    expect(byosIntegrationsConfig().outbound.allowPrivateHosts).toBe(true)
  })

  test('is always disabled in production', () => {
    process.env.NODE_ENV = 'production'
    process.env.OUTBOUND_ALLOW_PRIVATE_HOSTS = 'true'
    process.env.GITLAB_ALLOW_PRIVATE_HOSTS = 'true'

    expect(byosIntegrationsConfig().outbound.allowPrivateHosts).toBe(false)
  })
})
