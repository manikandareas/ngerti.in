import { Hono } from 'hono'

import { config } from '@/config'
import { apnsCredentials } from '@/lib/push/apns'
import { fcmProjectId } from '@/lib/push/fcm'
import { redisEnabled } from '@/lib/redis'

/** Raise only when an app already in the stores would misbehave. */
export const MOBILE_CONTRACT = 1
const MINIMUM_APP = '1.0.0'

type Deployment = {
  webUrl: string
  pairing: boolean
  push: { ios: boolean; android: boolean }
}

// Public: an app from the store asks this before anyone has signed in, so it
// says what the server can do and nothing about who uses it.
export function createMobileConfigRoute(read: () => Deployment) {
  return new Hono().get('/config', (c) => {
    const { webUrl, pairing, push } = read()

    c.header('Cache-Control', 'public, max-age=300')

    return c.json({
      contract: MOBILE_CONTRACT,
      minimumApp: MINIMUM_APP,
      name: 'Ngertiin',
      webUrl,
      features: { pairing, permissionAnswers: true, push },
    })
  })
}

export const mobileConfigRoute = createMobileConfigRoute(() => ({
  webUrl: config.auth.workspaceOrigin ?? config.auth.publicBaseUrl,
  // A pairing code lives in Redis, which a small deployment may not have.
  pairing: redisEnabled(),
  push: {
    ios: apnsCredentials()?.bundleId === 'ai.ngertiin.ios',
    android: Boolean(fcmProjectId()),
  },
}))
