import { afterEach, expect, test } from 'bun:test'

import { config } from '@/config'
import { cloudConfig } from '@/config/cloud'

import { assertCloudConfig } from './cloud'

const keys = [
  'ENABLED',
  'ENROLLMENT',
  'PROVISIONING',
  'MANAGED_AI',
  'PAYMENTS',
  'GLOBAL_STOP',
  'FIXTURES',
]
const previous = new Map(keys.map((k) => [k, process.env[`NGERTIIN_CLOUD_${k}`]]))

function restore() {
  for (const [k, v] of previous) {
    if (v === undefined) delete process.env[`NGERTIIN_CLOUD_${k}`]
    else process.env[`NGERTIIN_CLOUD_${k}`] = v
  }
}

afterEach(restore)

test('Cloud is opt-in and single organization deployments cannot enable it', () => {
  for (const k of keys) delete process.env[`NGERTIIN_CLOUD_${k}`]
  expect(Object.values(cloudConfig('multi_tenant')).some(Boolean)).toBe(false)
  process.env.NGERTIIN_CLOUD_ENABLED = '0'
  expect(cloudConfig('single_org').enabled).toBe(false)
  process.env.NGERTIIN_CLOUD_ENABLED = '1'
  expect(() => cloudConfig('single_org')).toThrow()
  expect(cloudConfig('multi_tenant').managedAI).toBe(false)
  process.env.NGERTIIN_CLOUD_GLOBAL_STOP = 'typo'
  expect(() => cloudConfig('multi_tenant')).toThrow()
})

test.each(['PROVISIONING', 'MANAGED_AI', 'PAYMENTS'])('unqualified %s fails closed', (key) => {
  for (const k of keys) delete process.env[`NGERTIIN_CLOUD_${k}`]
  process.env[`NGERTIIN_CLOUD_${key}`] = '1'
  expect(() => cloudConfig('multi_tenant')).toThrow()
  process.env.NGERTIIN_CLOUD_ENABLED = '1'
  expect(() => cloudConfig('multi_tenant')).toThrow()
})

test('legacy provider and shared runtime settings are rejected only for Cloud', () => {
  const legacy = { ...config, box: { ...config.box, billingUrl: 'https://example.invalid' } }
  const cloud = { ...config.cloud, enabled: true }

  expect(() => assertCloudConfig(legacy)).not.toThrow()
  expect(() => assertCloudConfig({ ...legacy, cloud })).toThrow()
  expect(() =>
    assertCloudConfig({ ...config, cloud, orgRuntime: { ...config.orgRuntime, required: true } }),
  ).toThrow()
  expect(() =>
    assertCloudConfig({ ...config, cloud: { ...cloud, fixtures: true }, mongoDb: 'atlas' }),
  ).toThrow()
})
