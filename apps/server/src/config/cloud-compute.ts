import { z } from 'zod'

import { optional } from './env'

// The operator pins the qualified, credential-free snapshot for this environment.
// A legacy INSTABOX_API_KEY must never activate or fund this adapter.
const profile = z
  .object({
    workspace: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
    snapshot: z.string().regex(/^sn_[a-z0-9]{16,64}$/),
    templateDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
    qualification: z.string().regex(/^[A-Za-z0-9._-]{8,100}$/),
    location: z.string().trim().min(1).max(100),
    runtimeVersion: z.string().regex(/^[a-zA-Z0-9._-]{1,100}$/),
  })
  .strict()

export function computerProfile(fixtures: boolean) {
  const key = optional('NGERTIIN_CLOUD_INSTABOX_API_KEY')?.trim()
  const manifest = optional('NGERTIIN_CLOUD_INSTABOX_PROFILE')

  if (!key && !manifest) return
  if (fixtures || !key || !manifest || /\s/u.test(key))
    throw new Error('Cloud Computers require a separate live key and qualified profile')
  try {
    return { ...profile.parse(JSON.parse(manifest)), getApiKey: () => key }
  } catch {
    throw new Error('Invalid Cloud Computer qualification profile')
  }
}
