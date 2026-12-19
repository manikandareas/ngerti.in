import type { AgentCredentialSelection } from '../../../api'

// Identity, not access: carried through normalize/prune untouched. An empty list
// is kept, not dropped: the backend reads a missing key as "keep what is stored".
export function teamIdentityOf(
  value: Partial<AgentCredentialSelection> | null | undefined,
): Pick<AgentCredentialSelection, 'teamIdentity' | 'personalCredentialIds'> {
  return {
    ...(value?.teamIdentity ? { teamIdentity: [...value.teamIdentity] } : {}),
    ...(value?.personalCredentialIds
      ? { personalCredentialIds: [...value.personalCredentialIds] }
      : {}),
  }
}

/** A pruned selection with `from`'s teamIdentity and own credentials carried over. */
export function keepTeamIdentity(
  pruned: Omit<AgentCredentialSelection, 'teamIdentity' | 'personalCredentialIds'>,
  from: AgentCredentialSelection,
): AgentCredentialSelection {
  return { ...pruned, ...teamIdentityOf(from) }
}
