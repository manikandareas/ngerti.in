import { describe, expect, test } from 'bun:test'

import { createCliRoutes } from '@/routes/cli'

describe('GET /cli/latest', () => {
  test('answers the newest version as plain text', async () => {
    const app = createCliRoutes({
      latest: () => Promise.resolve({ version: '0.5.4', url: 'https://x', body: '' }),
    })
    const res = await app.request('/latest')

    expect(res.status).toBe(200)
    expect(await res.text()).toBe('0.5.4\n')
  })

  test('says why when the release feed cannot be read', async () => {
    const res = await createCliRoutes({ latest: () => Promise.resolve(null) }).request('/latest')

    expect(res.status).toBe(503)
    expect(await res.text()).toContain('No CLI release is configured')
  })
})

describe('self-hosted CLI installer', () => {
  test('serves the installer from this deployment', async () => {
    const app = createCliRoutes({
      latest: () => Promise.resolve({ version: '0.5.4', url: 'http://localhost/cli/releases/0.5.4', body: '' }),
    })
    const res = await app.request('/install')

    expect(res.status).toBe(200)
    const script = await res.text()

    expect(script).toContain('NGERTIIN_API_URL')
    expect(script).toContain('/cli/releases/')
  })

  test('reports that distribution must be configured', async () => {
    const res = await createCliRoutes({ latest: () => Promise.resolve(null) }).request('/install')

    expect(res.status).toBe(503)
  })
})
