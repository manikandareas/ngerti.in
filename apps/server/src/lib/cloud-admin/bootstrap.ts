import { config } from '@/config'
import { consumeEmailOtp, requestEmailOtp } from '@/lib/email-otp'
import { normalizeEmail, SENDABLE_EMAIL } from '@/lib/email-otp-address'
import { signInWithVerifiedEmail } from '@/lib/identity'

import { closed } from './audit'
import { adminStore } from './store'

// Private command only. A new instance has no team that can invite its first operator.
// Proof of email creates an ordinary identity. A separate setup pins it and enrolls MFA.
export async function firstOwnerEmail(email: string, code?: string) {
  const { enabled, stopped, enrollment } = config.cloud
  const address = normalizeEmail(email)

  if (
    !enabled ||
    !stopped ||
    enrollment ||
    config.cloudAdmin.ownerId ||
    !SENDABLE_EMAIL.test(address) ||
    (await adminStore().owners.findOne({}))
  )
    throw closed()
  if (code === undefined) {
    await requestEmailOtp(address)

    return
  }
  const verified = await consumeEmailOtp(address, code)
  const user = await signInWithVerifiedEmail(verified, { operator: true })

  return user.id
}
