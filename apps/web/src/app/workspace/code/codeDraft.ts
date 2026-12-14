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

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function validStringMap(value: unknown) {
  return isRecord(value) && Object.values(value).every((item) => typeof item === 'string')
}

function validSelection(selection?: WorkspaceSelection) {
  if (selection?.mode === 'root') return true
  if (selection?.mode === 'existing') return typeof selection.path === 'string'
  if (selection?.mode !== 'worktree') return false
  const { baseRef, baseRefs } = selection

  return (
    (baseRef === undefined || typeof baseRef === 'string') &&
    (baseRefs === undefined || validStringMap(baseRefs))
  )
}

type StoredCodeDraft = Omit<CodeDraft, 'number'> & { number?: number }

export function validCodeDraft(value: unknown): value is StoredCodeDraft {
  if (!isRecord(value)) return false
  const draft = value as Partial<CodeDraft>

  return (
    typeof draft.id === 'string' &&
    draft.id.trim().length > 0 &&
    (draft.projectId === undefined || typeof draft.projectId === 'string') &&
    (draft.inheritCheckout === undefined || typeof draft.inheritCheckout === 'boolean') &&
    (draft.launching === undefined || typeof draft.launching === 'string') &&
    (draft.number === undefined || (Number.isSafeInteger(draft.number) && draft.number > 0)) &&
    (draft.permissionMode === undefined ||
      draft.permissionMode === 'auto' ||
      draft.permissionMode === 'bypass') &&
    (draft.credentialAccess === undefined ||
      (isRecord(draft.credentialAccess) &&
        Object.values(draft.credentialAccess).every(
          (ids) => Array.isArray(ids) && ids.every((id) => typeof id === 'string'),
        ))) &&
    (draft.choices === undefined ||
      (isRecord(draft.choices) &&
        Object.values(draft.choices).every(
          (choice) =>
            typeof choice?.runtimeId === 'string' &&
            (choice.pick === undefined || validStringMap(choice.pick)),
        ))) &&
    (draft.bot === undefined ||
      (typeof draft.bot?.id === 'string' &&
        typeof draft.bot.revision === 'string' &&
        !draft.models?.length)) &&
    (draft.models === undefined ||
      (Array.isArray(draft.models) &&
        draft.models.length <= 6 &&
        draft.models.every(
          (model) =>
            typeof model?.runtimeId === 'string' &&
            typeof model?.initialSessionConfig?.model === 'string',
        ))) &&
    (draft.comparisonId === undefined || typeof draft.comparisonId === 'string') &&
    validSelection(draft.selection)
  )
}

export function restoreCodeDrafts(saved: {
  drafts: unknown[]
  draftId?: string
  draftNumber?: number
}) {
  const seen = new Set<string>()
  const drafts: CodeDraft[] = []
  let draftNumber = saved.draftNumber ?? 0

  if (!Number.isSafeInteger(draftNumber) || draftNumber < 0) draftNumber = 0

  for (const [index, draft] of saved.drafts.entries()) {
    if (!validCodeDraft(draft) || seen.has(draft.id)) continue
    seen.add(draft.id)
    // Older drafts had no number. Use their original positions even if a sibling was invalid.
    const number = draft.number ?? saved.drafts.length - index

    drafts.push({ ...draft, number })
    draftNumber = Math.max(draftNumber, number)
  }
  const draftId =
    saved.draftId !== undefined && !seen.has(saved.draftId) ? drafts[0]?.id : saved.draftId

  return { drafts, draftId, draftNumber }
}
