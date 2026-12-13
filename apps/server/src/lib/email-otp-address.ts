import { AppError } from '@/lib/errors'

const ADDRESS = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/
// What a code is mailed to: dot atoms, '@', hostname labels (RFC 5321 without
// quoted forms), so a typo is answered instead of failing the send. An address
// outside it still signs in with a code an operator issued.
const ATOM = "[a-z0-9!#$%&'*+/=?^_`{|}~-]+"
const LABEL = '[a-z0-9](?:[a-z0-9-]*[a-z0-9])?'
const TLD = '[a-z][a-z0-9-]*[a-z0-9]'

export const SENDABLE_EMAIL = new RegExp(`^${ATOM}(?:\\.${ATOM})*@(?:${LABEL}\\.)+${TLD}$`)

export function normalizeEmail(email: string): string {
  const normalized = email.trim().toLowerCase()

  if (normalized.length > 254 || !ADDRESS.test(normalized)) throw invalidEmail()

  return normalized
}

export function invalidEmail(): AppError {
  return new AppError(
    400,
    'invalid_email',
    "That email address doesn't look right. Check it and try again.",
  )
}
