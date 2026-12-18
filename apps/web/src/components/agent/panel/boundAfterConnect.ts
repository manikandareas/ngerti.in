import { api } from '../../../api'

import { CONNECT_SELECTION_KEY, newConnectIds } from './connectCardModel'
import { allCredentialAccess, normalizeCredentialOptions } from './credentialAccess'

import type { ConnectProvider } from './connectCardModel'
import type { AgentCredentialOptions, AgentCredentialSelection } from '../../../api'

// Codex polls the link this way before treating a connect as failed: a bind can
// land a beat before the credential list shows it.
const CONFIRM_DELAYS_MS = [0, 500, 1000, 2000]

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export async function boundAfterConnect(
  teamId: string,
  provider: ConnectProvider,
  before: AgentCredentialSelection,
): Promise<{ options: AgentCredentialOptions; ids: string[] } | null> {
  let last: AgentCredentialOptions | null = null

  for (const delay of CONFIRM_DELAYS_MS) {
    await wait(delay)
    last = normalizeCredentialOptions(await api.agentGetCredentialOptions(teamId))
    const ids = newConnectIds(provider, before, allCredentialAccess(last))

    // Select only an unambiguous result; with several (a teammate bound one in
    // the same window) the row asks the user to pick in the credential picker.
    if (ids.length > 0) return { options: last, ids: ids.length === 1 ? ids : [] }
  }
  // Reconnecting an account the team already had adds no new id; select it if it is the only one.
  const existing = last ? allCredentialAccess(last)[CONNECT_SELECTION_KEY[provider]] : []

  return last && existing.length > 0
    ? { options: last, ids: existing.length === 1 ? existing : [] }
    : null
}
