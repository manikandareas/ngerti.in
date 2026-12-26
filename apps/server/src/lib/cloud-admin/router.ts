import { Hono } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { z } from 'zod'

import { cloudTransaction } from '@/lib/billing/storage'
import { AppError } from '@/lib/errors'

import { access } from './access'
import { audit, closed, denied, invalid } from './audit'
import { change, scopeOf } from './changes'
import { actionInput, objectId, otp, readInput } from './contract'
import { dashboard, readAction } from './dashboard'
import { beginRecovery, finishRecovery, identify, login, revoke } from './identity'
import { dispatchInvitation } from './invitations'
import { GLOBAL } from './policy'
import { privateConfig } from './settings'

import type { AuditRow } from './store'
import type { Context } from 'hono'

const password = z.string().min(16).max(256)
const credentials = z.object({ password, code: otp, stopOnly: z.boolean().optional() }).strict()
const recover = z.object({ password, recovery: z.string().regex(/^[a-zA-Z0-9-]{16,19}$/) }).strict()
const enroll = z.object({ challenge: z.string().regex(/^[a-zA-Z0-9_-]{43}$/), code: otp }).strict()
const session = z.object({ teamId: objectId.optional() }).strict()
const routes = ['login', 'recover', 'confirm', 'session', 'logout', 'dashboard', 'change'] as const
const allowed = z.enum(routes)

type Trace = {
  action: string
  owner: boolean
  context?: Pick<AuditRow, 'reason' | 'teamId' | 'caseRef'>
}

function checkOrigin(c: Context) {
  const cfg = privateConfig()
  const url = new URL(c.req.url)

  if (
    c.req.method !== 'POST' ||
    url.search ||
    c.req.header('Host') !== cfg.host ||
    c.req.header('Origin') !== cfg.origin ||
    !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(c.req.header('Content-Type') ?? '') ||
    (c.req.header('Sec-Fetch-Site') ?? 'same-origin') !== 'same-origin'
  )
    throw closed()

  return cfg
}

async function dispatch(c: Context, trace: Trace) {
  const cfg = checkOrigin(c)
  const route = allowed.parse(c.req.param('operation'))

  trace.action = route
  const raw = await c.req.text()

  if (raw.length > 16384) throw invalid()
  const data: unknown = JSON.parse(raw)
  const cookie = { path: '/', httpOnly: true, sameSite: 'Strict' as const, secure: !cfg.local }

  if (route === 'login') {
    const input = credentials.parse(data)
    const token = await login(input.password, input.code, input.stopOnly)

    setCookie(c, cfg.cookie, token, { ...cookie, maxAge: 8 * 3600 })

    return c.json({ ok: true })
  }
  if (route === 'recover') {
    const input = recover.parse(data)
    const result = await beginRecovery(input.password, input.recovery)

    deleteCookie(c, cfg.cookie, cookie)

    return c.json(result)
  }
  if (route === 'confirm') {
    const input = enroll.parse(data)

    return c.json(await finishRecovery(input.challenge, input.code))
  }
  const token = getCookie(c, cfg.cookie)
  const input = route === 'change' ? actionInput.parse(data) : undefined

  if (input) {
    const scope = scopeOf(input.command)

    trace.action = input.command.action
    trace.context = {
      caseRef: input.caseRef,
      reason: input.reason,
      ...(scope === GLOBAL ? {} : { teamId: scope }),
    }
  }
  const response = await cloudTransaction(async (tx) => {
    const who = await identify(tx, token)

    trace.owner = true
    if (route === 'logout') {
      await revoke(tx, who.session.ref)
      await audit(tx, { actor: 'owner', action: 'logout', subject: who.session.ref }, true)

      return { ok: true }
    }
    if (route === 'session') {
      const { teamId } = session.parse(data)

      if (teamId) await audit(tx, { actor: 'owner', action: 'stop_lookup', teamId }, true)

      return access(tx, who, teamId)
    }
    if (input) return change(tx, who, input, c.req.header('Idempotency-Key') ?? '')
    if (who.session.stopOnly || route !== 'dashboard') throw closed()
    const query = readInput.parse(data)

    trace.action = readAction(query)
    trace.context = { teamId: query.teamId }

    return dashboard(tx, who, query)
  })

  const command = input?.command

  if ((command?.action === 'invite' || command?.action === 'resend_invite') && 'id' in response)
    await dispatchInvitation(command.email, response.id)
  if (route === 'logout') deleteCookie(c, cfg.cookie, cookie)

  return c.json(response)
}

function failure(err: unknown) {
  if (err instanceof AppError) return err
  if (err instanceof z.ZodError || err instanceof SyntaxError) return invalid()

  return new AppError(503, 'controls_unavailable', 'Private controls unavailable')
}

// Separate origin and process. Never mount on index-app, its workspace proxy,
// public OpenAPI, shared session middleware or request/body telemetry.
export const ownerApi = new Hono()
ownerApi.all('/api/:operation', async (c) => {
  const trace: Trace = { action: 'request', owner: false }

  c.header('Cache-Control', 'no-store')
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Referrer-Policy', 'no-referrer')
  try {
    return await dispatch(c, trace)
  } catch (err) {
    const error = failure(err)
    const code = error.status >= 500 ? 'controls_unavailable' : error.code

    try {
      await denied(trace.action, code, trace.owner, trace.context)
    } catch {
      return c.json({ code: 'controls_unavailable' }, 503)
    }

    return c.json({ code }, error.status)
  }
})
ownerApi.notFound((c) => c.json({ code: 'not_found' }, 404))
