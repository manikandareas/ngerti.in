import { createHash } from 'node:crypto'
import type { ProviderConnection } from './types'

/** Changing a secret or label preserves the payer. Repointing a connection does not. */
export function providerIdentity(connection: ProviderConnection) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        connection.teamId,
        connection.connectionId,
        connection.scope,
        connection.ownerId,
        connection.provider,
        connection.billingMode,
        connection.backing,
        connection.baseUrl,
      ]),
    )
    .digest('hex')
}
