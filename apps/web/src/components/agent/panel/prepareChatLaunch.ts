import type { CodeHost } from '../../../app/workspace/code/CodeContext'
import { t } from '../../../i18n/index.ts'
import { agentTier } from '../../../lib/agentName.ts'
import {
  nextRegisteredProject,
  nextScratchEnabled,
  projectMatchesRuntime,
  nextTaskProject,
  takeNextTaskWorkspace,
} from '../../../lib/taskProjects.ts'
import { toast } from '../../ui/toast.ts'
import { uid } from './stall.ts'
import type { PanelCtx } from './ctx'
import type { ThisComputer } from '../../../lib/agentName.ts'

export type StartChatCtx = Pick<
  PanelCtx,
  | 'currentUser'
  | 'credentialAccessRef'
  | 'defaultPermissionMode'
  | 'kubeContextRef'
  | 'lastCredentialSyncedRef'
  | 'newConversationRuntime'
  | 'newConversationSessionConfig'
  | 'newConversationProviderConnectionId'
  | 'newConversationCredentialAccess'
  | 'setActiveId'
  | 'setBypassBySession'
  | 'setTabs'
  | 'syncTranscriptNow'
  | 'teamId'
  | 'uploadingTabsRef'
  | 'urlRef'
  | 'onOpenAgentSettings'
> & { projectComputer: ThisComputer; codeHost?: CodeHost | null }

export function prepareChatLaunch(ctx: StartChatCtx) {
  const {
    currentUser,
    projectComputer,
    credentialAccessRef,
    defaultPermissionMode: directPermissionMode,
    kubeContextRef,
    lastCredentialSyncedRef,
    newConversationRuntime,
    newConversationSessionConfig,
    newConversationProviderConnectionId,
    newConversationCredentialAccess,
    setActiveId,
    setBypassBySession,
    setTabs,
    syncTranscriptNow,
    teamId,
    uploadingTabsRef,
    urlRef,
    onOpenAgentSettings,
  } = ctx

  const code = ctx.codeHost
  const defaultPermissionMode = code?.bot?.permissionMode ?? directPermissionMode

  if (
    code?.draft?.bot &&
    (!code.bot ||
      code.bot.runtimeId !== newConversationRuntime?.id ||
      code.bot.providerConnectionId !== newConversationProviderConnectionId)
  ) {
    toast.error(t('Choose a Bot with an available connection on this computer.'))

    return false
  }
  if (newConversationRuntime?.status !== 'active') {
    toast.error(
      t('Choose an available runtime'),
      t('Connect or enable a runtime in Settings → Computers.'),
      onOpenAgentSettings
        ? { action: { label: t('Runtime settings'), onClick: onOpenAgentSettings } }
        : undefined,
    )

    // Refused: no conversation was opened, so the draft stays with the caller.
    return false
  }
  const registered = code ? code.project : nextRegisteredProject(teamId)

  if (
    code &&
    (!teamId ||
      !code.draft ||
      code.draft.inheritCheckout ||
      code.draft.launching ||
      !registered ||
      registered.archivedAt ||
      registered.unregisteredAt ||
      registered.id !== code.draft.projectId)
  ) {
    toast.error(t('Choose a project'))

    return false
  }
  const scratch = !code && nextScratchEnabled(teamId)

  if (scratch && newConversationRuntime.kind !== 'local') {
    toast.error(t('Choose a computer agent for the scratch folder.'))

    return false
  }
  const onThisComputer =
    newConversationRuntime.kind === 'local' &&
    (registered
      ? projectMatchesRuntime(registered, newConversationRuntime)
      : agentTier(newConversationRuntime, projectComputer) === 'local')

  if ((registered || nextTaskProject(teamId)) && !onThisComputer) {
    toast.error(t('This project needs a runtime on this computer.'))

    return false
  }
  const id = uid()
  const sessionId = uid()
  const reconcile = code?.launch(sessionId)
  const workspace =
    code?.draft && registered
      ? {
          kind: 'folder' as const,
          path: registered.rootPath,
          projectId: registered.id,
          selection: code.draft.selection,
          projectRevision: registered.revision,
          scratch: undefined,
        }
      : takeNextTaskWorkspace(
          teamId,
          scratch ? newConversationRuntime.kind === 'local' : onThisComputer,
        )
  return {
    currentUser,
    credentialAccessRef,
    kubeContextRef,
    lastCredentialSyncedRef,
    newConversationRuntime,
    newConversationSessionConfig,
    newConversationProviderConnectionId,
    newConversationCredentialAccess,
    setActiveId,
    setBypassBySession,
    setTabs,
    syncTranscriptNow,
    teamId,
    uploadingTabsRef,
    urlRef,
    code,
    defaultPermissionMode,
    id,
    sessionId,
    reconcile,
    workspace,
  }
}
