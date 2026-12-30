// Every way into a server, without a screen: each ends in a session or a named problem.
import {
  CryptoDigestAlgorithm,
  CryptoEncoding,
  digestStringAsync,
  getRandomBytes,
} from 'expo-crypto'
import { openAuthSessionAsync } from 'expo-web-browser'

import { ApiError, createApi } from '../../api/client'
import { needsUpdate } from '../../api/config'
import { servers } from '../../api/servers'

import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { MobileConfig } from '../../api/config'
import type { Server } from '../../api/servers'

const REDIRECT = 'ngertiin://google-callback'

export type Provider = 'google' | 'apple' | 'oidc'
export type Granted = { token: string; user: { id: string; name: string; email?: string } }
export type Problem =
  | 'unreachable'
  | 'tooOld'
  | 'tooNew'
  | 'expired'
  | 'wrongCode'
  | 'codeOver'
  | 'wrongPassword'
  | 'tooMany'
  | 'noEmail'
  | 'noTeam'
  | 'unknown'

export class ConnectError extends Error {
  constructor(readonly problem: Problem) {
    super(problem)
  }
}

const PROBLEMS: Record<string, Problem> = {
  pairing_expired: 'expired',
  otp_invalid: 'wrongCode',
  invalid_code: 'wrongCode',
  invalid_mfa_code: 'wrongCode',
  mfa_challenge_expired: 'codeOver',
  mfa_too_many_attempts: 'tooMany',
  otp_too_many_attempts: 'tooMany',
  otp_cooldown: 'tooMany',
  login_rate_limited: 'tooMany',
  login_busy: 'tooMany',
  rate_limited: 'tooMany',
  invalid_credentials: 'wrongPassword',
  unauthorized: 'wrongPassword',
  email_not_configured: 'noEmail',
  otp_send_failed: 'noEmail',
}

export function problemOf(error: unknown): Problem {
  if (error instanceof ConnectError) return error.problem
  if (error instanceof ApiError) return PROBLEMS[error.code] ?? 'unknown'

  // Everything that is not an answer from the server: no network, no host, no reply in time.
  return 'unreachable'
}

/** The token of a second step, when the server wants one before it lets this person in. */
export function secondStep(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.code !== 'mfa_required') return null
  const { mfaToken } = (error.details ?? {}) as { mfaToken?: unknown }

  return typeof mfaToken === 'string' ? mfaToken : null
}

const base64Url = (text: string) =>
  text.replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')

const visitor = (origin: string) =>
  createApi({ origin, token: () => Promise.resolve(null), onSignedOut: () => undefined })
const member = (origin: string, token: string) =>
  createApi({ origin, token: () => Promise.resolve(token), onSignedOut: () => undefined })

export function connector(origin: string) {
  const api = visitor(origin)
  const post = <T>(path: string, body: unknown) => api.send<T>('POST', path, body)

  return {
    /** Refuses a server this app cannot work with, before anyone types a password. */
    async check(): Promise<void> {
      const config = await api.get<MobileConfig>('/mobile/config').catch((error: unknown) => {
        throw error instanceof ApiError ? new ConnectError('tooOld') : error
      })

      if (needsUpdate(config)) throw new ConnectError('tooNew')
    },

    /** The providers this server signs people in with. None is a normal answer. */
    async providers(): Promise<Provider[]> {
      const response = await api.raw('/auth/social/login').catch(() => null)
      const named = response?.headers.get('X-Ngertiin-Social-Providers')?.split(',') ?? []

      return named.filter((name): name is Provider => ['google', 'apple', 'oidc'].includes(name))
    },

    redeem: (secret: string) => post<Granted>('/auth/pairings/redeem', { secret }),
    sendCode: (email: string) => post<unknown>('/auth/email/request-code', { email }),
    enterCode: (email: string, code: string) =>
      post<Granted>('/auth/email/verify-code', { email, code }),
    password: (email: string, password: string) =>
      post<Granted>('/auth/password/sign-in', { email, password }),
    secondFactor: (mfaToken: string, code: string) =>
      post<Granted>('/auth/mfa/verify', { mfaToken, code }),

    /** Signs in on the provider's own page. Null when the person closes it. */
    async social(provider: Provider): Promise<Granted | null> {
      const codeVerifier = hex(getRandomBytes(32))
      const clientState = hex(getRandomBytes(16))
      const digest = await digestStringAsync(CryptoDigestAlgorithm.SHA256, codeVerifier, {
        encoding: CryptoEncoding.BASE64,
      })
      const { handle } = await post<{ handle: string }>('/auth/native/session', {
        redirectUri: REDIRECT,
        codeChallenge: base64Url(digest),
        codeChallengeMethod: 'S256',
        clientState,
      })
      const page = `${origin}/auth/social/${provider}/start?handle=${encodeURIComponent(handle)}`
      const result = await openAuthSessionAsync(page, REDIRECT)

      if (result.type !== 'success') return null
      const back = new URL(result.url).searchParams

      // Another request's answer must not sign anyone in here.
      if (back.get('state') !== clientState || !back.get('code')) throw new ConnectError('unknown')

      return post<Granted>('/auth/native/session/redeem', {
        handle,
        codeVerifier,
        code: back.get('code'),
      })
    },
  }
}

/** "Bukan saya": end the session that was just made, and keep nothing of it. */
export async function discard(origin: string, { token }: Granted): Promise<void> {
  await member(origin, token)
    .send('DELETE', '/auth/sessions/current')
    .catch(() => undefined)
}

export type Welcome = {
  server: Server
  bots: { id: string; name: string; avatar?: string; background?: string }[]
  computers: number
}

export type Invitation = {
  id: string
  team?: { name: string }
  acceptedAt?: string
  rejectedAt?: string
}
export async function invitations(at: string, who: Granted) {
  const { invitations } = await member(at, who.token).get<{ invitations: Invitation[] }>(
    '/invitations',
  )

  return invitations.filter((i) => !i.acceptedAt && !i.rejectedAt && i.team?.name)
}
export async function joinWorkspace(
  at: string,
  who: Granted,
  pick: { name: string } | { invitation: string },
) {
  const api = member(at, who.token)

  if ('name' in pick) await api.send('POST', '/teams', { name: pick.name.trim() })
  else await api.send('POST', `/invitations/${encodeURIComponent(pick.invitation)}/accept`)
}

/** Keeps the session and reads what is waiting behind it. */
export async function enter(origin: string, granted: Granted): Promise<Welcome> {
  const { token, user } = granted
  const api = member(origin, token)
  const { teams } = await api.get<{ teams: { id: string; name: string }[] }>('/teams')
  const known = servers.list().find((s) => s.origin === origin && s.user.id === user.id)
  const team = teams.find((item) => item.id === known?.teamId) ?? teams[0]

  if (!team) throw new ConnectError('noTeam')
  const query = { teamId: team.id }
  // The welcome is only a greeting: it never stops someone from getting in.
  const [chats, devices] = await Promise.all([
    api
      .get<{ conversations: AgentConversation[] }>('/agent/conversations', query)
      .catch(() => ({ conversations: [] })),
    api.get<{ devices: unknown[] }>('/agent/devices', query).catch(() => ({ devices: [] })),
  ])
  const server: Server = {
    id: known?.id ?? hex(getRandomBytes(16)),
    origin,
    name: team.name,
    user: { id: user.id, name: user.name },
    teamId: team.id,
  }

  await servers.add(server, token)

  return {
    server,
    bots: chats.conversations
      .filter((chat) => chat.avatar)
      .map((chat) => ({
        id: chat.sessionId,
        name: chat.title,
        avatar: chat.avatar,
        background: chat.avatarBackground,
      })),
    computers: devices.devices.length,
  }
}
