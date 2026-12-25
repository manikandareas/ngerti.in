import type { CloudSelection, CloudSummary } from '../../api/cloud'
import type { ComposerProps } from '../agent/panel/composerProps'

export type PendingSend = CloudSelection & {
  context: string
  message: string
  mode?: 'queue'
  accepted: boolean
}

/** The account the composer sends with, and whose workspace and session it is. */
export function composerAccount({
  runtimeControl: control,
  managedOffer,
  mentionScope,
}: Pick<ComposerProps, 'runtimeControl' | 'managedOffer' | 'mentionScope'>) {
  const target = control?.options?.find((item) => item.id === control.value?.id)

  return {
    teamId: control?.teamId ?? mentionScope?.teamId,
    target,
    id:
      managedOffer?.connectionId ?? control?.value?.connectionId ?? target?.apiKeyOf?.connectionId,
    // A Bot's chat passes no runtime state of its own; its control names the Bot's session.
    sessionId: control?.sessionId,
    chatId: mentionScope?.sessionId,
  }
}

export type ComposerAccount = ReturnType<typeof composerAccount>

/** The draft, workspace and account a decision is opened for. Another one closes it. */
export function decisionContext(
  { teamId, sessionId, id }: ComposerAccount,
  { draftKey, managedOffer }: Pick<ComposerProps, 'draftKey' | 'managedOffer'>,
) {
  if (!teamId) return

  return JSON.stringify([teamId, draftKey, sessionId, id, managedOffer?.selectionId])
}

/** Only an account that may run on Ngertiin's plan or Computer needs the allowance. */
export function usesCloud({ id, target }: ComposerAccount, managedOffer?: CloudSelection) {
  return Boolean(id) || Boolean(managedOffer) || Boolean(target?.local?.box)
}

export function isManagedAccount(
  { id, target }: ComposerAccount,
  summary?: CloudSummary,
  managedOffer?: CloudSelection,
) {
  return (
    Boolean(managedOffer) ||
    Boolean(target?.apiKeyOf?.managed) ||
    (Boolean(id) && id === summary?.offer?.connectionId)
  )
}

/** The account is the one on offer now, on the terms it was picked under. */
export function offerStands(
  { id }: ComposerAccount,
  summary?: CloudSummary,
  managedOffer?: CloudSelection,
) {
  const offer = summary?.offer

  if (!offer || offer.connectionId !== id) return false

  return (
    !managedOffer ||
    (managedOffer.revision === summary.revision && managedOffer.version === offer.version)
  )
}

/** The person's own account, on the Computer the plan provides. */
export function runsOnPlanComputer({ target }: ComposerAccount, summary?: CloudSummary) {
  const runtimeId = summary?.offer?.runtimeId

  return Boolean(runtimeId) && runtimeId === (target?.apiKeyOf?.runtimeId ?? target?.id)
}

/** Whether the run in progress is this session's, so its time limit belongs here. */
export function runsHere({ sessionId }: ComposerAccount, summary?: CloudSummary) {
  return Boolean(sessionId) && summary?.activeRun?.sessionId === sessionId
}

/** The confirmed request still matches the draft's context and the terms on screen. */
export function confirmedFor(pending: PendingSend, context?: string, summary?: CloudSummary) {
  return (
    pending.accepted &&
    pending.context === context &&
    pending.version === summary?.offer?.version &&
    pending.connectionId === summary.offer.connectionId &&
    pending.revision === summary.revision
  )
}
