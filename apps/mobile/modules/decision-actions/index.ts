import { requireOptionalNativeModule } from 'expo'

export type DecisionOrigin = { server: string; accountId: string; teamId: string }

const actions = requireOptionalNativeModule<{
  setOrigins(origins: readonly DecisionOrigin[]): void
}>('DecisionActions')

/** Replace the whole list on sign-in, sign-out or a change to lock-screen answers. */
export function setOrigins(origins: readonly DecisionOrigin[]): void {
  actions?.setOrigins(
    origins.map(({ server, accountId, teamId }) => ({ server, accountId, teamId })),
  )
}
