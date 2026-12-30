import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { getCookie } from 'hono/cookie'
import { z } from 'zod'

import { redeemDeviceJoinToken } from '@/lib/agent/devices/join-tokens'
import { requestEmailOtp, verifyEmailOtp } from '@/lib/email-otp'
import { AppError } from '@/lib/errors'
import { getDeletionRequest, requestAccountDeletion } from '@/lib/identity/account-deletion'
import { readAIConsent, saveAIConsent } from '@/lib/identity/ai-consent'
import { MAX_AVATAR_UPLOAD_BYTES, removeAvatar, uploadAvatar } from '@/lib/identity/avatar-upload'
import { codeAccountPreferences, codePreferencesSchema } from '@/lib/identity/code-preferences'
import { setPasswordWithEmailCode, signInFromRequest } from '@/lib/identity/password'
import { updateProfile } from '@/lib/identity/profile'
import { FIRST_TOUCH_COOKIE, recordSignupSource } from '@/lib/identity/signup-source'
import { startSession } from '@/lib/identity/start-session'
import { isCloud } from '@/lib/instance/cloud'
import { canCreateTeam } from '@/lib/instance/policy'
import {
  findNativeDeliveryTarget,
  redeemNativeSession,
  registerNativeSession,
} from '@/lib/native-auth'
import { clientIp, signInSource } from '@/lib/request-origin'
import { zv } from '@/lib/validate'
import * as authMiddleware from '@/middleware/auth'
// per request: see auth.late-binding.test.ts
import { authMfa } from '@/routes/auth-mfa'
import { authSessions } from '@/routes/auth-sessions'

import { googleSignIn } from './auth-google'
import { socialAuth } from './auth-social'

import type { AuthVariables } from '@/middleware/auth'

const requireAuth: typeof authMiddleware.requireAuth = (c, n) => authMiddleware.requireAuth(c, n)

export const auth = new Hono<{ Variables: AuthVariables }>()
auth.route('/social', socialAuth)
auth.route('/sessions', authSessions)
auth.route('/mfa', authMfa)

auth.get('/me', requireAuth, async (c) => {
  const cliToken = c.get('cliToken')

  return c.json({
    ...c.get('user'),
    canCreateTeam: await canCreateTeam(),
    ...(isCloud() ? { cloudEnabled: true } : {}),
    ...(cliToken ? { cliToken } : {}),
  })
})

auth.get('/account-deletion', requireAuth, async (c) =>
  c.json(await getDeletionRequest(c.get('userId'))),
)

auth.post('/account-deletion', requireAuth, async (c) =>
  c.json(await requestAccountDeletion(c.get('user'), await c.req.json().catch(() => null)), 202),
)

auth.get('/ai-consent', requireAuth, async (c) => c.json(await readAIConsent(c.get('userId'))))

auth.put('/ai-consent', requireAuth, async (c) =>
  c.json(await saveAIConsent(c.get('userId'), await c.req.json().catch(() => null))),
)

auth.get('/me/code', requireAuth, async (c) =>
  c.json(await codeAccountPreferences(c.get('userId'))),
)
auth.patch('/me/code', requireAuth, zv('json', codePreferencesSchema), async (c) =>
  c.json(await codeAccountPreferences(c.get('userId'), c.req.valid('json'))),
)

auth.patch('/me', requireAuth, async (c) =>
  c.json(await updateProfile(c.get('userId'), await c.req.json())),
)

export const avatarBodyLimit = bodyLimit({
  maxSize: MAX_AVATAR_UPLOAD_BYTES,
  onError: (c) =>
    c.json(
      {
        error: {
          code: 'avatar_too_large',
          message: 'Use an image under 2 MB',
          requestId: c.get('requestId'),
        },
      },
      413,
    ),
})

auth.put('/me/avatar', requireAuth, avatarBodyLimit, async (c) =>
  c.json(await uploadAvatar(c.get('userId'), new Uint8Array(await c.req.arrayBuffer()))),
)

auth.delete('/me/avatar', requireAuth, async (c) => c.json(await removeAvatar(c.get('userId'))))

auth.post('/password/sign-in', async (c) =>
  c.json(await startSession(c, await signInFromRequest(c.req.raw))),
)

auth.post('/password/set', async (c) => {
  // Creates the account when the email is new.
  const user = await setPasswordWithEmailCode(await c.req.json().catch(() => null))

  await recordSignupSource(user, 'password', getCookie(c, FIRST_TOUCH_COOKIE))

  return c.json(await startSession(c, user))
})

// Email OTP sign-in/sign-up for teams not on Google Workspace. Errors follow
// the AppError envelope (unlike /google/sign-in, whose GraphQL-ish shape is
// what the external web login page expects).
auth.post('/email/request-code', async (c) => {
  const body = (await c.req.json().catch(() => null)) as { email?: unknown } | null
  const email = typeof body?.email === 'string' ? body.email : ''

  await requestEmailOtp(
    email,
    clientIp(c.req.header('CF-Connecting-IP'), c.req.header('X-Forwarded-For')),
    signInSource((name) => c.req.header(name)),
  )

  return c.json({ ok: true })
})

auth.post('/email/verify-code', async (c) => {
  const body = (await c.req.json().catch(() => null)) as {
    email?: unknown
    code?: unknown
  } | null
  const email = typeof body?.email === 'string' ? body.email : ''
  const code = typeof body?.code === 'string' ? body.code.trim() : ''

  const user = await verifyEmailOtp(email, code)

  await recordSignupSource(user, 'email', getCookie(c, FIRST_TOUCH_COOKIE))

  return c.json(await startSession(c, user))
})

// ── Native-app sign-in (RFC 8252). These endpoints are unauthenticated by
// necessity — see lib/native-auth.ts for why that is safe. ──

auth.post('/native/session', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
  const { handle, expiresInSec } = await registerNativeSession({
    redirectUri: body?.redirectUri,
    codeChallenge: body?.codeChallenge,
    codeChallengeMethod: body?.codeChallengeMethod,
    clientState: body?.clientState,
  })

  return c.json({ handle, expiresInSec }, 201)
})

// Strictly less powerful than redeem — see findNativeDeliveryTarget for the
// invariants that keep it that way. POST, and the handle in the body rather
// than the path, so it stays out of access logs and Referer headers.
auth.post('/native/session/delivery', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
  const delivery = await findNativeDeliveryTarget(body?.handle)

  if (!delivery) {
    throw new AppError(404, 'invalid_handle', 'This sign-in request is no longer valid')
  }

  return c.json(delivery)
})

auth.post('/native/session/redeem', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
  const user = await redeemNativeSession(body?.handle, body?.codeVerifier, body?.code)

  return c.json(await startSession(c, user))
})

// `ngertiin agent --join`: a one-time token from the device's owner becomes a
// credential for this device alone. No session is involved, so this stays public.
const deviceJoinSchema = z.object({
  token: z.string().min(1).max(200),
  label: z.string().trim().min(1).max(200),
  platform: z.string().trim().min(1).max(64),
  model: z.string().trim().min(1).max(64).optional(),
  mode: z.enum(['bridge', 'full_runtime']).optional(),
})

auth.post('/devices/join', zv('json', deviceJoinSchema), async (c) => {
  const { token, ...device } = c.req.valid('json')
  const joined = await redeemDeviceJoinToken(token, device)

  if (!joined)
    throw new AppError(401, 'invalid_join_token', 'This join token is invalid, used or expired')

  return c.json(joined, 201)
})

auth.post('/google/sign-in', googleSignIn)
