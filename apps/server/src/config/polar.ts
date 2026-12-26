import { optional } from './env'

export const polarSandbox = {
  token: optional('POLAR_SANDBOX_ACCESS_TOKEN'),
  secret: optional('POLAR_SANDBOX_WEBHOOK_SECRET'),
  enabled: process.env.NODE_ENV !== 'production' && Boolean(optional('POLAR_SANDBOX_ACCESS_TOKEN')),
}
