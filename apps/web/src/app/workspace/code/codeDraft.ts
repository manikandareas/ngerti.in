import type { AgentCredentialSelection } from '../../../api/agent-credential-types'
import type { NewChatChoice } from '../../../components/agent/panel/newChatChoice'
import type { PermissionMode } from '../../../lib/permissionMode'
import type { WorkspaceSelection } from '../../../api/agent-types'

export type CodeDraft = {
  id: string
  number: number
  permissionMode?: PermissionMode
  credentialAccess?: AgentCredentialSelection
  projectId?: string
  choices?: Record<string, NewChatChoice>
  bot?: { id: string; revision: string }
  inheritCheckout?: boolean
  launching?: string
  models?: import('../../../lib/projectAttempts').Choice[]
  comparisonId?: string
  selection: WorkspaceSelection
}

export function validCodeDraft(draft: Partial<CodeDraft>) {
  return (
    typeof draft?.id === 'string' &&
    (draft.number === undefined || (Number.isSafeInteger(draft.number) && draft.number > 0)) &&
    (draft.permissionMode === undefined ||
      draft.permissionMode === 'auto' ||
      draft.permissionMode === 'bypass') &&
    (draft.credentialAccess === undefined ||
      (draft.credentialAccess &&
        typeof draft.credentialAccess === 'object' &&
        Object.values(draft.credentialAccess).every(
          (ids) => Array.isArray(ids) && ids.every((id) => typeof id === 'string'),
        ))) &&
    (!draft.choices ||
      (typeof draft.choices === 'object' &&
        !Array.isArray(draft.choices) &&
        Object.values(draft.choices).every(
          (choice) =>
            typeof choice?.runtimeId === 'string' &&
            (choice.pick === undefined ||
              (choice.pick &&
                typeof choice.pick === 'object' &&
                !Array.isArray(choice.pick) &&
                Object.values(choice.pick).every((value) => typeof value === 'string'))),
        ))) &&
    (!draft.bot ||
      (typeof draft.bot.id === 'string' &&
        typeof draft.bot.revision === 'string' &&
        !draft.models?.length)) &&
    (!draft.models ||
      (Array.isArray(draft.models) &&
        draft.models.length <= 6 &&
        draft.models.every(
          (model) =>
            typeof model?.runtimeId === 'string' &&
            typeof model?.initialSessionConfig?.model === 'string',
        ))) &&
    (draft.comparisonId === undefined || typeof draft.comparisonId === 'string') &&
    ['root', 'existing', 'worktree'].includes(draft.selection?.mode ?? '')
  )
}
