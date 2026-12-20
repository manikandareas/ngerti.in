import { t } from '../../../i18n/index.ts'
import { agentTier, isThisComputer, usable } from '../../../lib/agentName.ts'
import { agentDisplayName } from '../../../views/settings/agentPresentation.ts'

import type { RuntimeControl } from './RuntimeSelector'
import type { ThisComputer } from '../../../lib/agentName.ts'
import type { Project } from '../../../lib/projectRegistry'
import type { RuntimeInstance } from '../../../types/runtime.ts'

/** Whether the picked agent can take a message now: its Box first, then its sign-in. */
export type AgentReachability = 'ready' | 'signIn' | 'offline'

/**
 * The computer's name when it is an instabox Box that is not connected, else null. A send
 * resumes such a Box (box-wake.ts) whichever state it is parked in, so to a person it is
 * neither offline nor signed out: nothing about it stops the message. Its machine state is not
 * asked for — the runtime list does not carry it, and the answer would not change what the
 * composer says. A `k8s` Box is a managed runtime's pod, which a send does not bring back, so
 * it keeps the offline banner rather than a promise the send cannot keep.
 */
export function pausedBoxLabel(local: RuntimeInstance['local']): string | null {
  // A cloud computer (`docker`) is started by a send the same way.
  const wakes = local?.box?.provider === 'instabox' || local?.box?.provider === 'docker'

  return local?.online === false && wakes ? local.deviceLabel : null
}

/**
 * One answer for the dot, the banner and the send button. Agents without a Box have no dot,
 * and neither has a paused one: sending resumes it, so the composer only says it is paused
 * (useComputerNotice). Signed out is only the agent CLI's own status, as its Box reports it;
 * the usage probe's sign-in hint is a guess (it cannot see a token in the environment), so it
 * never counts.
 */
export function selectedAgentReachability(
  control: Pick<RuntimeControl, 'value' | 'options'> | undefined,
): AgentReachability | null {
  const id = control?.value?.id

  if (!id || control.value?.keyState) return null
  const local = control.options?.find((instance) => instance.id === id)?.local

  if (pausedBoxLabel(local) !== null) return null
  if (local?.online === false) return 'offline'
  if (local?.signedIn === false) return 'signIn'

  return local ? 'ready' : null
}

/** The agent, never just its computer: it is "Claude Code on Sam’s MacBook" that signs out. */
export function selectedAgentName(control: Pick<RuntimeControl, 'value' | 'options'>): string {
  const { value } = control
  const local = control.options?.find((instance) => instance.id === value?.id)?.local

  if (!value) return t('The runtime')
  if (!local) return value.label

  return t('{runtime} on {computer}', {
    runtime: agentDisplayName({ provider: value.provider, label: value.label, local }),
    computer: local.deviceLabel,
  })
}

/** The conversation's own agent is disabled or no longer in the workspace. */
export function runtimeGone(control: RuntimeControl | undefined): control is RuntimeControl {
  return Boolean(control?.unavailable && control.value?.id)
}

/**
 * The conversation should leave its agent, not wait for it: the agent is gone, or its
 * computer is offline and this person may move the conversation.
 */
export function shouldSwitchAgent(control: RuntimeControl | undefined): boolean {
  if (control?.value?.keyState) return false
  const offline = selectedAgentReachability(control) === 'offline'

  return (offline && Boolean(control?.onSelect)) || runtimeGone(control)
}

/** What the banner and the send button say about a gone agent. */
export function runtimeGoneText(control: Pick<RuntimeControl, 'value'>): string {
  if (control.value?.keyState === 'unavailable') {
    if (control.value.needsCatalog)
      return t('Update this computer to check which models are available.')
    if (control.value.modelUnavailable)
      return control.value.canManageKey
        ? t('Choose a supported model in the account settings.')
        : t('Ask your team admin to enable a supported model for this account.')

    return control.value.canManageKey
      ? t('Reconnect this account in provider settings.')
      : t('This account is unavailable. Ask your team admin to restore access.')
  }
  const name = control.value?.label ?? t('The runtime')

  // On a person's computer, losing access looks the same as removal: the server never says
  // which, so a computer's existence is not revealed to someone it is no longer shared with.
  return control.value?.id?.startsWith('local_')
    ? t(
        '{name} is no longer available. It was removed, or its computer is no longer shared with you.',
        {
          name,
        },
      )
    : t('{name} is no longer available.', { name })
}

/** Why the next message cannot go, or null when it can: no agent, or one that cannot take it. */
export function runtimeControlSendBlock(control: RuntimeControl | undefined): string | null {
  if (control?.value?.keyState === 'checking') return t('Checking connection…')
  if (control?.value?.keyState === 'unavailable') return runtimeGoneText(control)
  if (control?.onSelect && (!control.value || control.value.status === 'disabled'))
    return t('Choose an account to send')
  // Its agent was removed: a message would only come back as runtime_not_found.
  if (runtimeGone(control))
    return control.onSelect ? t('Choose an account to send') : runtimeGoneText(control)
  const reachability = selectedAgentReachability(control)

  if (reachability === 'offline') return t('Its computer is offline')
  if (reachability === 'signIn') return t('The runtime needs to sign in')

  return null
}

/**
 * No agent a new conversation could start on (none, or only signed-out, offline
 * or deleting ones), so sending can only mean setting one up. Unknown while the
 * list loads or fails: never claimed then.
 */
export function noAgentToRun(
  instances: readonly RuntimeInstance[],
  loading: boolean,
  error: string | null,
): boolean {
  return !loading && !error && !instances.some((i) => usable(i) && !i.deletion)
}

/** Local setup cannot fix a project bound to a different computer. */
export function draftRuntimeSetup(
  eligible: readonly RuntimeInstance[],
  loading: boolean,
  error: string | null,
  project?: {
    computer: Project['computer']
    here: ThisComputer
    catalog: readonly RuntimeInstance[]
  },
) {
  if (!noAgentToRun(eligible, loading, error)) return
  if (project?.here) {
    const { computer, here, catalog } = project
    const local = catalog.filter(
      (agent) => agent.kind === 'local' && agentTier(agent, here) === 'local',
    )

    if (
      !isThisComputer(here, { userId: computer.ownerId, deviceId: computer.deviceId }) &&
      !noAgentToRun(local, false, null)
    )
      return 'project'
  }

  return 'runtime'
}
