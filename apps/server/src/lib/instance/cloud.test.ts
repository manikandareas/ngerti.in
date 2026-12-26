import { afterEach, beforeEach, expect, test } from 'bun:test'

import { config } from '@/config'
import { cloudConfig } from '@/config/cloud'

import { assertCloudConfig } from './cloud'

const keys = [
  'ENABLED',
  'ENROLLMENT',
  'PROVISIONING',
  'MANAGED_AI',
  'AI_BASE_URL',
  'AI_API_KEY',
  'AI_MODEL',
  'AI_LOCATION',
  'PILOT_BUDGET',
  'LOGIN_INVITE',
  'PAYMENTS',
  'GLOBAL_STOP',
  'FIXTURES',
]
const previous = new Map(keys.map((k) => [k, process.env[`NGERTIIN_CLOUD_${k}`]]))

function restore() {
  for (const [k, v] of previous) {
    if (v === undefined) Reflect.deleteProperty(process.env, `NGERTIIN_CLOUD_${k}`)
    else process.env[`NGERTIIN_CLOUD_${k}`] = v
  }
}

beforeEach(() => {
  for (const k of keys) Reflect.deleteProperty(process.env, `NGERTIIN_CLOUD_${k}`)
})
afterEach(restore)

test('Cloud is opt-in and single organization deployments cannot enable it', () => {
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
  process.env[`NGERTIIN_CLOUD_${key}`] = '1'
  expect(() => cloudConfig('multi_tenant')).toThrow()
  process.env.NGERTIIN_CLOUD_ENABLED = '1'
  expect(() => cloudConfig('multi_tenant')).toThrow()
})

test.each([
  ['https://openrouter.ai/api/v1', 'deepseek/deepseek-v4.1-flash-1214'],
  ['https://api.deepseek.com', 'deepseek-flash'],
  ['https://provider.example/gateway/v1', 'vendor/flash'],
])('Cloud AI preserves the configured provider base %s', (baseUrl, model) => {
  process.env.NGERTIIN_CLOUD_AI_BASE_URL = `${baseUrl}/`
  process.env.NGERTIIN_CLOUD_AI_MODEL = model
  process.env.NGERTIIN_CLOUD_AI_API_KEY = 'fixture-only-key'
  expect(cloudConfig('single_org').aiProvider).toBeUndefined()

  process.env.NGERTIIN_CLOUD_ENABLED = '1'
  const cloud = cloudConfig('multi_tenant')

  expect(cloud.aiProvider?.baseUrl).toBe(baseUrl)
  expect(cloud.aiProvider?.model).toBe(model)
  expect(cloud.aiProvider?.getApiKey()).toBe('fixture-only-key')
  expect(JSON.stringify(cloud)).not.toContain('fixture-only-key')
  expect(cloud.managedAI).toBe(false)
  process.env.NGERTIIN_CLOUD_MANAGED_AI = '1'
  expect(() => cloudConfig('multi_tenant')).toThrow('Live Cloud providers have not been qualified')
})

test('live managed AI requires a declared processing location and a bounded operator window', () => {
  Object.assign(process.env, {
    NGERTIIN_CLOUD_ENABLED: '1',
    NGERTIIN_CLOUD_MANAGED_AI: '1',
    NGERTIIN_CLOUD_AI_BASE_URL: 'https://fixture.example/v1',
    NGERTIIN_CLOUD_AI_MODEL: 'deepseek-flash',
    NGERTIIN_CLOUD_AI_API_KEY: 'synthetic',
  })
  const policy = {
    start: '2026-01-01T00:00:00Z',
    end: '2026-01-31T00:00:00Z',
    aiCents: 100,
    aiReserveCents: 10,
    computerCents: 2500,
    computerUsageCents: 500,
    computerReserveCents: 100,
  }

  process.env.NGERTIIN_CLOUD_PILOT_BUDGET = JSON.stringify(policy)
  expect(() => cloudConfig('multi_tenant')).toThrow('Live Cloud providers')
  process.env.NGERTIIN_CLOUD_AI_LOCATION = 'Synthetic location'
  const live = cloudConfig('multi_tenant')

  expect(live.managedAI).toBe(true)
  expect(live.provisioning).toBe(false)
  expect(live.aiProvider?.location).toBe('Synthetic location')
  expect(live.budget).toEqual(policy)
  const extended = { ...policy, end: '2026-02-07T00:00:00Z' }

  for (const extensionDays of [undefined, 5, 6.5, 8]) {
    process.env.NGERTIIN_CLOUD_PILOT_BUDGET = JSON.stringify({ ...extended, extensionDays })
    expect(() => cloudConfig('multi_tenant')).toThrow('Invalid Cloud pilot budget')
  }
  const approved = { ...extended, extensionDays: 6 }

  process.env.NGERTIIN_CLOUD_PILOT_BUDGET = JSON.stringify(approved)
  expect(cloudConfig('multi_tenant').budget).toEqual(approved)
  process.env.NGERTIIN_CLOUD_PILOT_BUDGET = JSON.stringify(policy)
  process.env.NGERTIIN_CLOUD_LOGIN_INVITE = 'person+pilot@example.com'
  expect(() => cloudConfig('multi_tenant')).toThrow('Cloud login invitations')
  process.env.NGERTIIN_CLOUD_MANAGED_AI = '0'
  const invited = cloudConfig('multi_tenant')

  expect(invited.loginInvite?.('PERSON+pilot@example.com')).toBe(true)
  expect(invited.loginInvite?.('person@example.com')).toBe(false)
  expect(JSON.stringify(invited)).not.toContain('person+pilot')
  Reflect.deleteProperty(process.env, 'NGERTIIN_CLOUD_LOGIN_INVITE')
  process.env.NGERTIIN_CLOUD_MANAGED_AI = '1'
  process.env.NGERTIIN_CLOUD_PILOT_BUDGET = JSON.stringify({ ...policy, aiCents: 0 })
  expect(() => cloudConfig('multi_tenant')).toThrow('Invalid Cloud pilot budget')
  Reflect.deleteProperty(process.env, 'NGERTIIN_CLOUD_PILOT_BUDGET')
  expect(() => cloudConfig('multi_tenant')).toThrow('Live Cloud providers')
})

test('Cloud AI requires a complete profile and a clean HTTPS base URL', () => {
  process.env.NGERTIIN_CLOUD_ENABLED = '1'
  expect(cloudConfig('multi_tenant').aiProvider).toBeUndefined()
  process.env.NGERTIIN_CLOUD_AI_API_KEY = 'fixture-only-key'
  expect(() => cloudConfig('multi_tenant')).toThrow('together')
  process.env.NGERTIIN_CLOUD_AI_MODEL = 'deepseek-flash'
  for (const raw of [
    'invalid',
    'http://provider.example/v1',
    'https://user:pass@provider.example',
    'https://provider.example/v1?key=value',
    'https://provider.example/v1#fragment',
    'https://provider.example/v1/chat/completions/',
  ]) {
    process.env.NGERTIIN_CLOUD_AI_BASE_URL = raw
    expect(() => cloudConfig('multi_tenant')).toThrow('NGERTIIN_CLOUD_AI_BASE_URL')
  }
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
