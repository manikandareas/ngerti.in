import type { Context } from 'hono'
import { AppError } from '@/lib/errors'
import { signInWithGoogleCode } from '@/lib/identity'
import { recordSignupSource } from '@/lib/identity/signup-source'
import { startSession } from '@/lib/identity/start-session'
import {
  abandonNativeSession,
  completeNativeSession,
  findPendingNativeSession,
} from '@/lib/native-auth'
import type { NativeDeliveryTarget } from '@/lib/native-auth'
import type { AuthVariables } from '@/middleware/auth'

export async function googleSignIn(c: Context<{ Variables: AuthVariables }>) {
  const body = (await c.req.json().catch(() => null)) as {
    code?: unknown
    redirectUri?: unknown
    handle?: unknown
    firstTouch?: unknown
  } | null
  const code = typeof body?.code === 'string' ? body.code : null
  const redirectUri = typeof body?.redirectUri === 'string' ? body.redirectUri : undefined
  const handle = typeof body?.handle === 'string' && body.handle !== '' ? body.handle : undefined

  if (!code || !redirectUri) {
    return c.json(
      {
        errors: [
          {
            message: 'Failed to sign in',
            extensions: {
              description: !code
                ? 'Missing Google authorization code'
                : 'Missing Google redirect URI',
            },
          },
        ],
      },
      400,
    )
  }

  // Resolved up front so the success and failure paths below can both return to the app.
  let delivery: NativeDeliveryTarget | null = null

  if (handle) {
    delivery = await findPendingNativeSession(handle)
    if (!delivery) {
      return c.json(
        {
          errors: [
            {
              message: 'Failed to sign in',
              extensions: {
                description: 'This sign-in request has expired — please try again from the app',
              },
            },
          ],
        },
        400,
      )
    }
  }

  try {
    const user = await signInWithGoogleCode(code, redirectUri)

    // localhost's server makes this call, so it forwards the browser's cookie.
    await recordSignupSource(user, 'google', body?.firstTouch)

    if (handle && delivery) {
      // No session here: the app starts its own by redeeming, so neither the
      // landing page nor the browser sees a credential.
      const completed = await completeNativeSession(handle, user.id)

      if (!completed) {
        return c.json(
          {
            errors: [
              {
                message: 'Failed to sign in',
                extensions: {
                  description: 'This sign-in request has expired — please try again from the app',
                },
              },
            ],
            nativeDelivery: delivery,
          },
          400,
        )
      }

      // `code` must reach the app only via the loopback redirect — it is what
      // proves the redeemer is the machine that just authenticated.
      return c.json({
        // The browser still never sees a credential, but the public user id is
        // needed by localhost to merge the anonymous download visitor into the
        // same PostHog person the desktop app identifies after redemption.
        data: { googleSignIn: { user: { id: user.id } } },
        nativeDelivery: { ...delivery, code: completed.deliveryCode },
      })
    }

    // Without a handle, only the localhost website's server calls this.
    return c.json({ data: { googleSignIn: await startSession(c, user, true) } })
  } catch (e) {
    if (handle) await abandonNativeSession(handle)

    return c.json(
      {
        errors: [
          {
            message: 'Failed to sign in',
            extensions: {
              description: e instanceof Error ? e.message : String(e),
              ...(e instanceof AppError ? { code: e.code, details: e.details } : {}),
            },
          },
        ],
        // Lets the landing page bounce the browser back to the app with the
        // failure, rather than leave it waiting on a listener nothing will hit.
        ...(delivery ? { nativeDelivery: delivery } : {}),
      },
      e instanceof AppError && e.status === 403 ? 403 : 400,
    )
  }
}
