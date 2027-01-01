import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { verifySecondFactor } from '@/lib/identity/mfa'
import { passkeyAssertionOptions, passkeyRegistrationOptions } from '@/lib/identity/mfa-passkeys'
import { users } from '@/lib/identity/shared'
import { generateOpaqueToken, hashToken } from '@/lib/oauth/tokens'
import { ObjectId } from 'mongodb'

const CHALLENGE_TTL_MS = 5 * 60 * 1000

// ── Sign-in challenge: what a sign-in returns instead of a session. ──

type MfaChallengeDoc = {
  _id: string
  userId: string
  expiresAt: Date
  /** Set when the app asks to answer with a passkey. */
  passkeyChallenge?: string
  /** One browser ceremony. The browser never receives the MFA token. */
  desktop?: {
    redirectUri: string
    clientState: string
    handleHash?: string
    options?: Awaited<ReturnType<typeof passkeyAssertionOptions>>
    deliveryHash?: string
    assertion?: object
  }
  /** A registration can only be redeemed by its originating, authenticated session. */
  enrollment?: {
    sessionId: string
    redirectUri: string
    clientState: string
    options?: Awaited<ReturnType<typeof passkeyRegistrationOptions>>
    deliveryHash?: string
    registration?: object
  }
  /** Started by localhost's server, so the session is recorded as `startSession` would. */
  viaWebsite?: boolean
}

const mfaChallenges = () => db().collection<MfaChallengeDoc>('mfa_challenges')

export async function setupMfaChallengeIndexes(): Promise<void> {
  await mfaChallenges().createIndex(
    { 'desktop.handleHash': 1 },
    { sparse: true, name: 'desktop_passkey_handle' },
  )
  await mfaChallenges().createIndex(
    { expiresAt: 1 },
    { expireAfterSeconds: 0, name: 'mfa_challenges_ttl' },
  )
}

export async function createMfaChallenge(userId: string, viaWebsite = false): Promise<string> {
  const token = generateOpaqueToken()

  await mfaChallenges().insertOne({
    _id: hashToken(token),
    userId,
    expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
    ...(viaWebsite ? { viaWebsite } : {}),
  })

  return token
}

async function liveChallenge(mfaToken: unknown) {
  const _id = typeof mfaToken === 'string' && mfaToken ? hashToken(mfaToken) : null
  const challenge = _id
    ? await mfaChallenges().findOne({ _id, expiresAt: { $gt: new Date() } })
    : null

  if (!challenge) {
    throw new AppError(401, 'mfa_challenge_expired', 'This sign-in has expired. Sign in again.')
  }

  return challenge
}

/** To finish a sign-in with a passkey instead of a code. */
export async function mfaChallengePasskeyOptions(mfaToken: unknown) {
  const challenge = await liveChallenge(mfaToken)
  const user = await users().findOne(
    { _id: new ObjectId(challenge.userId) },
    { projection: { mfa: 1 } },
  )
  const options = await passkeyAssertionOptions(user?.mfa?.passkeys)

  await mfaChallenges().updateOne(
    { _id: challenge._id },
    { $set: { passkeyChallenge: options.challenge }, $unset: { desktop: '' } },
  )

  return options
}

/** Whose sign-in a challenge was, once `code` passes; the challenge is then spent. */
export async function verifyMfaChallenge(
  mfaToken: unknown,
  code: unknown,
): Promise<{ userId: string; viaWebsite: boolean }> {
  const challenge = await liveChallenge(mfaToken)

  await verifySecondFactor(challenge.userId, code, challenge.passkeyChallenge ?? null)
  // A code is single-use, so only one request can get here per challenge; the
  // delete is what keeps a stolen token from being reused afterwards.
  if (!(await mfaChallenges().findOneAndDelete({ _id: challenge._id }))) {
    throw new AppError(401, 'mfa_challenge_expired', 'This sign-in has expired. Sign in again.')
  }

  return { userId: challenge.userId, viaWebsite: challenge.viaWebsite === true }
}

const expired = () =>
  new AppError(401, 'mfa_challenge_expired', 'This sign-in has expired. Sign in again.')

const opaque = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value)

function browserReturn(redirectUri: unknown, clientState: unknown) {
  if (
    !opaque(clientState) ||
    typeof redirectUri !== 'string' ||
    !/^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}\/callback$/.test(redirectUri) ||
    !URL.canParse(redirectUri) ||
    Number(new URL(redirectUri).port) < 1024
  )
    throw new AppError(400, 'invalid_request', 'Invalid desktop sign-in request.')
  return { redirectUri, clientState }
}

// A browser handle, a return code delivered on this computer, and the MFA
// challenge retained by the app each have a different purpose. The browser
// can only deposit a signed assertion, never obtain a session.
export async function startDesktopPasskey(
  mfaToken: unknown,
  redirectUri: unknown,
  clientState: unknown,
) {
  if (!opaque(mfaToken))
    throw new AppError(400, 'invalid_request', 'Invalid desktop sign-in request.')
  const callback = browserReturn(redirectUri, clientState)
  const options = await mfaChallengePasskeyOptions(mfaToken)
  const handle = generateOpaqueToken()
  const result = await mfaChallenges().updateOne(
    {
      _id: hashToken(mfaToken),
      expiresAt: { $gt: new Date() },
      passkeyChallenge: options.challenge,
    },
    { $set: { desktop: { handleHash: hashToken(handle), ...callback, options } } },
  )
  if (!result.matchedCount) throw expired()

  return { handle }
}

export async function desktopPasskeyOptions(handle: unknown) {
  if (!opaque(handle)) throw expired()
  const record = await mfaChallenges().findOne({
    'desktop.handleHash': hashToken(handle),
    expiresAt: { $gt: new Date() },
  })
  if (!record?.desktop?.options) throw expired()

  return record.desktop.options
}

export async function returnDesktopPasskey(handle: unknown, assertion: object | null) {
  if (!opaque(handle)) throw expired()
  const delivery = generateOpaqueToken()
  const record = await mfaChallenges().findOneAndUpdate(
    { 'desktop.handleHash': hashToken(handle), expiresAt: { $gt: new Date() } },
    assertion
      ? {
          $unset: { 'desktop.handleHash': '', 'desktop.options': '' },
          $set: { 'desktop.deliveryHash': hashToken(delivery), 'desktop.assertion': assertion },
        }
      : { $unset: { desktop: '', passkeyChallenge: '' } },
    { returnDocument: 'before' },
  )
  if (!record?.desktop) throw expired()
  const url = new URL(record.desktop.redirectUri)

  url.searchParams.set('state', record.desktop.clientState)
  if (assertion) url.searchParams.set('code', delivery)
  else url.searchParams.set('error', 'sign_in_failed')

  return { redirect: url.href }
}

// The original verifier still checks the WebAuthn origin, RP, challenge,
// credential, signature and counter. A return code alone never satisfies MFA.
export async function takeDesktopPasskey(mfaToken: unknown, delivery: unknown) {
  if (!opaque(mfaToken) || !opaque(delivery)) throw expired()
  const record = await mfaChallenges().findOneAndUpdate(
    {
      _id: hashToken(mfaToken),
      'desktop.deliveryHash': hashToken(delivery),
      expiresAt: { $gt: new Date() },
    },
    { $unset: { desktop: '' } },
    { returnDocument: 'before' },
  )
  const assertion = record?.desktop?.assertion

  if (!assertion || typeof assertion !== 'object' || Array.isArray(assertion)) throw expired()

  return assertion
}

// Registration shares the five-minute TTL index, with a disjoint key space.
// No session credential or authenticator secret is sent to the browser.
function enrollmentId(handle: unknown) {
  if (!opaque(handle)) throw expired()
  return 'registration:' + hashToken(handle)
}

export async function startEnrollment(
  userId: string,
  sessionId: string,
  redirectUri: unknown,
  clientState: unknown,
) {
  const callback = browserReturn(redirectUri, clientState)
  const options = await passkeyRegistrationOptions(userId)
  const handle = generateOpaqueToken()
  await mfaChallenges().insertOne({
    _id: enrollmentId(handle),
    userId,
    expiresAt: new Date(Date.now() + CHALLENGE_TTL_MS),
    enrollment: { sessionId, ...callback, options },
  })
  return handle
}

export async function enrollmentOptions(handle: unknown) {
  const doc = await mfaChallenges().findOne({
    _id: enrollmentId(handle),
    expiresAt: { $gt: new Date() },
  })
  if (!doc?.enrollment?.options) throw expired()
  return doc.enrollment.options
}

export async function returnEnrollment(handle: unknown, registration: object | null) {
  const query = {
    _id: enrollmentId(handle),
    expiresAt: { $gt: new Date() },
    'enrollment.options': { $exists: true },
  }
  const delivery = generateOpaqueToken()
  const doc = registration
    ? await mfaChallenges().findOneAndUpdate(
        query,
        {
          $unset: { 'enrollment.options': '' },
          $set: {
            'enrollment.deliveryHash': hashToken(delivery),
            'enrollment.registration': registration,
          },
        },
        { returnDocument: 'before' },
      )
    : await mfaChallenges().findOneAndDelete(query)
  if (!doc?.enrollment) throw expired()
  const url = new URL(doc.enrollment.redirectUri)
  url.searchParams.set('state', doc.enrollment.clientState)
  if (registration) url.searchParams.set('code', delivery)
  else url.searchParams.set('error', 'sign_in_failed')
  return { redirect: url.href }
}

export async function takeEnrollment(
  userId: string,
  sessionId: string,
  handle: unknown,
  code: unknown,
) {
  if (!opaque(code)) throw expired()
  const doc = await mfaChallenges().findOneAndDelete({
    _id: enrollmentId(handle),
    userId,
    expiresAt: { $gt: new Date() },
    'enrollment.sessionId': sessionId,
    'enrollment.deliveryHash': hashToken(code),
  })
  if (!doc?.enrollment?.registration) throw expired()
  return doc.enrollment.registration
}
