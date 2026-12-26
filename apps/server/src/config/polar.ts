import { z } from 'zod'

import { optional } from './env'

const sandboxProduct = '5e819375-a9d3-4d39-9d0b-24d3192149a2'

export function polarEnvironment(production: boolean, productId?: string) {
  const product = production ? (productId ?? '').toLowerCase() : sandboxProduct

  return {
    sandbox: !production,
    product,
    validCatalog:
      !production || (product !== sandboxProduct && z.string().uuid().safeParse(product).success),
    api: production ? 'https://api.polar.sh' : 'https://sandbox-api.polar.sh',
    origin: production ? 'https://polar.sh' : 'https://sandbox.polar.sh',
    accounts: production ? 'polarProductionAccounts' : 'polarSandboxAccounts',
    events: production ? 'polarProductionEvents' : 'polarSandboxEvents',
    actor: production ? 'polar-production' : 'polar-sandbox',
  }
}

const production = process.env.NODE_ENV === 'production'
const environment = polarEnvironment(production, optional('POLAR_PRODUCTION_PRODUCT_ID'))
const token = production
  ? optional('POLAR_PRODUCTION_ACCESS_TOKEN')
  : optional('POLAR_SANDBOX_ACCESS_TOKEN')
const secret = production
  ? optional('POLAR_PRODUCTION_WEBHOOK_SECRET')
  : optional('POLAR_SANDBOX_WEBHOOK_SECRET')

export const polarConfig = {
  ...environment,
  enabled: environment.validCatalog && Boolean(token),
  token,
  secret,
}
