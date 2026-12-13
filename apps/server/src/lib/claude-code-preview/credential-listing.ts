// Flattens a conversation's selected credentials into a provider-agnostic list
// the Claude Code runtime's MCP can render and then fetch by (provider, id),
// alongside the ones the actor may use but the conversation has not selected.
// The `credentialPath` is the provider route suffix shared by the ordinary
// team API and the legacy agent-session compatibility mount. Both reuse the
// same selection gate + vending logic.
import { getAgentCredentialOptions } from '@/routes/agent/credential-options'
import { getAgentCredentialAccess } from '@/routes/agent-sessions/shared'
import { describeCredentialIdentities } from './credential-identities'
import type {
  ClaudeCodeCredentialEntry,
  SelectionKey,
  SessionCredentials,
} from './credential-lister'
import type { AgentRef } from '@/lib/agents/identity'
import type { AgentCredentialOptions, AgentCredentialSelection } from '@/routes/agent/types'

import { CREDENTIAL_LISTERS } from './credential-sources'

export type {
  ClaudeCodeCredentialEntry,
  SessionCredentials,
  UnselectedCredentialEntry,
} from './credential-lister'

export function partitionCredentials(
  selection: AgentCredentialSelection,
  options: AgentCredentialOptions,
): SessionCredentials {
  const parts = (Object.keys(CREDENTIAL_LISTERS) as SelectionKey[]).map((key) =>
    CREDENTIAL_LISTERS[key](selection[key], options),
  )

  return describeCredentialIdentities(
    {
      selected: parts.flatMap((part) => part.selected),
      unselected: parts.flatMap((part) => part.unselected),
    },
    selection,
    options,
  )
}

export function flattenSelectedCredentials(
  selection: AgentCredentialSelection,
  options: AgentCredentialOptions,
): ClaudeCodeCredentialEntry[] {
  return partitionCredentials(selection, options).selected
}

export async function listSessionCredentials(
  agent: AgentRef,
  teamId: string,
): Promise<SessionCredentials> {
  const [selection, options] = await Promise.all([
    getAgentCredentialAccess(agent, teamId),
    getAgentCredentialOptions(teamId, agent.userId),
  ])

  const owner = agent.conversationOwnerUserId

  if (!owner || owner === agent.userId) return partitionCredentials(selection, options)
  const [ownerSelection, ownerOptions] = await Promise.all([
    getAgentCredentialAccess({ ...agent, userId: owner }, teamId),
    getAgentCredentialOptions(teamId, owner),
  ])

  return partitionCredentials(
    { ...selection, deviceIds: ownerSelection.deviceIds },
    { ...options, devices: ownerOptions.devices },
  )
}

export async function listSelectedCredentials(
  agent: AgentRef,
  teamId: string,
): Promise<ClaudeCodeCredentialEntry[]> {
  return (await listSessionCredentials(agent, teamId)).selected
}

export { CREDENTIAL_LISTERS } from './credential-sources'
