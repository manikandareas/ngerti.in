import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

import { z } from 'zod'

import { stripTrailingSlashes } from '@/lib/agent/text-scan'

import { computerProfile } from './cloud-compute'
import { optional } from './env'
import { polarConfig } from './polar'

import type { InstanceMode } from './platform'

function switchValue(name: string, raw?: string) {
  if (raw === undefined || raw === '0' || raw === 'false') return false
  if (raw === '1' || raw === 'true') return true
  throw new Error(`NGERTIIN_CLOUD_${name} must be 0 or 1`)
}

const cents = z.number().int().positive().max(100_000_000)
const budget = z
  .object({
    start: z.string().datetime(),
    end: z.string().datetime(),
    extensionDays: z.number().int().min(1).max(7).optional(),
    aiCents: cents,
    computerCents: cents,
    computerUsageCents: cents.optional(),
    aiReserveCents: cents,
    computerReserveCents: cents,
  })
  .strict()
  .refine(
    (b) =>
      Date.parse(b.start) < Date.parse(b.end) &&
      Date.parse(b.end) - Date.parse(b.start) <= (31 + (b.extensionDays ?? 0)) * 86400_000,
  )

function pilotBudget() {
  const raw = optional('NGERTIIN_CLOUD_PILOT_BUDGET')

  if (!raw) return
  try {
    return budget.parse(JSON.parse(raw))
  } catch {
    throw new Error('Invalid Cloud pilot budget or billing window')
  }
}

function aiBaseUrl(raw: string) {
  const url = URL.parse(raw)

  if (
    !url ||
    !raw.toLowerCase().startsWith('https://') ||
    url.username ||
    url.password ||
    /[?#\s\\]/u.test(raw) ||
    stripTrailingSlashes(url.pathname).endsWith('/chat/completions')
  )
    throw new Error(
      'NGERTIIN_CLOUD_AI_BASE_URL must be an HTTPS API base without credentials, query, fragment or /chat/completions',
    )

  return stripTrailingSlashes(url.href)
}

// The development launcher starts Bun in apps/server. Read only the Cloud
// profile, and never combine a partial override with another provider's key.
function developmentProfile() {
  const file = new URL('../../../../.env', import.meta.url)

  if (process.env.NODE_ENV !== 'development' || !existsSync(file)) return {}
  const env = parseEnv(readFileSync(file, 'utf8'))

  return {
    raw: env.NGERTIIN_CLOUD_AI_BASE_URL?.trim(),
    model: env.NGERTIIN_CLOUD_AI_MODEL?.trim(),
    apiKey: env.NGERTIIN_CLOUD_AI_API_KEY?.trim(),
    location: env.NGERTIIN_CLOUD_AI_LOCATION?.trim(),
  }
}

function profile() {
  const raw = optional('NGERTIIN_CLOUD_AI_BASE_URL')?.trim()
  const apiKey = optional('NGERTIIN_CLOUD_AI_API_KEY')?.trim()
  const model = optional('NGERTIIN_CLOUD_AI_MODEL')?.trim()

  const location = optional('NGERTIIN_CLOUD_AI_LOCATION')?.trim()

  if (raw || model || apiKey) return { raw, model, apiKey, location }
  const root = developmentProfile()

  return { ...root, location: location ?? root.location }
}

function aiProvider() {
  const { raw, apiKey, model, location } = profile()

  if (!raw && !apiKey && !model) return
  if (!raw || !apiKey || !model)
    throw new Error(
      'Set NGERTIIN_CLOUD_AI_BASE_URL, NGERTIIN_CLOUD_AI_API_KEY and NGERTIIN_CLOUD_AI_MODEL together',
    )

  if (/\s/u.test(apiKey) || !/^[a-z0-9][a-z0-9_.:/-]{0,199}$/iu.test(model))
    throw new Error('Invalid NGERTIIN_CLOUD_AI_API_KEY or NGERTIIN_CLOUD_AI_MODEL')

  // Keep the platform secret out of serialized policy and provider metadata.
  const credentialVersion = createHash('sha256').update(apiKey).digest().readUIntBE(0, 6)

  return {
    baseUrl: aiBaseUrl(raw),
    model,
    credentialVersion,
    location: location === '' ? null : (location ?? null),
    getApiKey: () => apiKey,
  }
}

// A single deployment invitation for a login-only pilot without an existing team.
// Do not serialize the recipient or allow a live supplier in this mode.
function loginInvite() {
  const raw = optional('NGERTIIN_CLOUD_LOGIN_INVITE')

  if (!raw) return
  const address = z.string().trim().max(254).email().parse(raw).toLowerCase()

  return (email: string) => email.trim().toLowerCase() === address
}

function cloudFlags() {
  return {
    budget: pilotBudget(),
    loginInvite: loginInvite(),
    enrollment: switchValue('ENROLLMENT', optional('NGERTIIN_CLOUD_ENROLLMENT')),
    provisioning: switchValue('PROVISIONING', optional('NGERTIIN_CLOUD_PROVISIONING')),
    managedAI: switchValue('MANAGED_AI', optional('NGERTIIN_CLOUD_MANAGED_AI')),
    payments: switchValue('PAYMENTS', optional('NGERTIIN_CLOUD_PAYMENTS')),
    stopped: switchValue('GLOBAL_STOP', optional('NGERTIIN_CLOUD_GLOBAL_STOP')),
    fixtures: switchValue('FIXTURES', optional('NGERTIIN_CLOUD_FIXTURES')),
  }
}

function cloudProviders(enabled: boolean, flags: ReturnType<typeof cloudFlags>) {
  const provider = enabled ? aiProvider() : undefined
  const computer = enabled ? computerProfile(flags.fixtures) : undefined

  if (
    !flags.fixtures &&
    ((flags.provisioning && (!computer || !flags.managedAI)) ||
      (flags.managedAI && (!flags.budget || !provider?.location)))
  )
    throw new Error('Live Cloud providers have not been qualified')

  return { aiProvider: provider, computer }
}

export function cloudConfig(mode: InstanceMode) {
  const enabled = switchValue('ENABLED', optional('NGERTIIN_CLOUD_ENABLED'))
  const flags = cloudFlags()

  if (enabled && mode !== 'multi_tenant') throw new Error('Cloud requires multi_tenant mode')
  if (!enabled && Object.values(flags).some(Boolean))
    throw new Error('Cloud switches require NGERTIIN_CLOUD_ENABLED=1')
  if (
    flags.loginInvite &&
    (!flags.budget || flags.fixtures || flags.provisioning || flags.managedAI)
  )
    throw new Error('Cloud login invitations require a bounded window and disabled suppliers')
  if (
    flags.payments &&
    (!polarConfig.enabled ||
      !polarConfig.secret ||
      flags.fixtures !== polarConfig.sandbox ||
      flags.loginInvite)
  )
    throw new Error('Cloud checkout requires a qualified payment adapter and catalog')

  return { enabled, ...flags, ...cloudProviders(enabled, flags) }
}
