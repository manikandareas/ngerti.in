import { expect, test } from 'bun:test'

import { createMobileConfigRoute } from './mobile-config'

test('names the web address and the push services it was given', async () => {
  const app = createMobileConfigRoute(() => ({
    webUrl: 'https://ngertiin.example',
    pairing: true,
    push: { ios: true, android: false },
  }))
  const response = await app.request('/config')

  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('public, max-age=300')
  expect(await response.json()).toEqual({
    contract: 1,
    minimumApp: '1.0.0',
    name: 'Ngertiin',
    webUrl: 'https://ngertiin.example',
    features: { pairing: true, permissionAnswers: true, push: { ios: true, android: false } },
  })
})
