import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { useCloud } from '../../api/cloud'
import { t } from '../../i18n'
import { runtimeStateOf, subscribeRuntimeStates } from '../../lib/agentRuntimeStates'
import { runtimeTurnActive } from '../../lib/runtimeExecution'

import { CloudComposer, CloudUsage } from './CloudComposer'
import { SessionOperations } from './CloudOperation'
import {
  composerAccount,
  confirmedFor,
  decisionContext,
  isManagedAccount,
  offerStands,
  runsHere,
  runsOnPlanComputer,
  usesCloud,
} from './composerState'
import { recovery } from './format'

import type { PendingSend } from './composerState'
import type { ComposerSend } from '../agent/panel/composerMentionChips'
import type { ComposerProps } from '../agent/panel/composerProps'

function subscribeOnline(listener: () => void) {
  window.addEventListener('online', listener)
  window.addEventListener('offline', listener)

  return () => {
    window.removeEventListener('online', listener)
    window.removeEventListener('offline', listener)
  }
}

const serverRuntimeState = () => runtimeStateOf(null)

const messageOf = (...[text, files, mentions, options]: Parameters<ComposerSend>) =>
  JSON.stringify([text.trim(), files, mentions ?? [], options?.mode])

/** The account in use, its allowance, and whether both can be trusted right now. */
function useCloudAccount(props: ComposerProps) {
  const { managedOffer } = props
  const account = composerAccount(props)
  const { sessionId } = account
  const sessionState = useSyncExternalStore(
    subscribeRuntimeStates,
    () => runtimeStateOf(sessionId),
    serverRuntimeState,
  )
  const executing = runtimeTurnActive(props.runtimeState ?? sessionState)
  const query = useCloud(
    usesCloud(account, managedOffer) && !props.readOnly ? account.teamId : undefined,
    executing,
  )
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  )

  const connected = online && !query.isError
  const managed = query.enabled && isManagedAccount(account, query.data, managedOffer)

  return {
    account,
    query,
    connected,
    managed,
    /** This session's run is spending the allowance now. */
    running: managed && executing && connected && runsHere(account, query.data),
  }
}

export function useCloudComposer(props: ComposerProps) {
  const { managedOffer } = props
  const { account, query, connected, managed, running } = useCloudAccount(props)
  const { data: summary, refetch } = query
  const offer = summary?.offer
  const [dialog, setDialog] = useState<{ kind: 'review' | 'send'; context: string }>()
  const pending = useRef<PendingSend | null>(null)
  const context = managed && offer ? decisionContext(account, props) : undefined

  if (dialog && dialog.context !== context) setDialog(undefined)

  function blocked() {
    if (!managed) return
    if (!connected)
      return t('You’re offline or usage could not be refreshed. Your draft will stay here.')
    if (!summary) return t('Checking your allowance…')
    if (!offerStands(account, summary, managedOffer))
      return t('This selection changed. Review your account before sending.')

    return recovery(summary, true)
  }

  const issue = blocked()

  useEffect(() => {
    if (!managed) return
    const refresh = () => void refetch()

    const cancelPending = () => {
      pending.current = null
      setDialog(undefined)
    }

    window.addEventListener('online', refresh)
    window.addEventListener('offline', cancelPending)

    return () => {
      window.removeEventListener('online', refresh)
      window.removeEventListener('offline', cancelPending)
    }
  }, [managed, refetch])

  const send: ComposerSend = (...args) => {
    if (!managed) return props.onSend(...args)
    if (issue || !summary || !offer || !context) return false
    const queued = pending.current

    if (queued?.accepted && (queued.message !== messageOf(...args) || !offer.accepted)) return false
    if (offer.accepted) return props.onSend(...args)
    pending.current = {
      version: offer.version,
      connectionId: offer.connectionId,
      revision: summary.revision,
      context,
      message: messageOf(...args),
      mode: args[3]?.mode,
      accepted: false,
    }
    setDialog({ kind: 'send', context })

    return false
  }

  // A consent response can arrive after a workspace, draft, or account switch.
  // Only resume the exact request the user confirmed, at most once.
  const afterDecision = (submit: (mode?: 'queue') => void) => {
    const queued = pending.current

    if (dialog || !queued) return
    const current = !issue && confirmedFor(queued, context, summary)

    // The decision is saved, but a newer refresh replaced the one that would show it.
    if (current && !offer?.accepted && query.isFetching) return
    try {
      if (current && offer?.accepted) submit(queued.mode)
    } finally {
      pending.current = null
    }
  }

  const customer = !managed && runsOnPlanComputer(account, summary)
  const review = () => {
    if (context) setDialog({ kind: 'review', context })
  }
  const usage = (managed || customer) && (
    <CloudUsage
      summary={summary}
      managed={managed}
      teamPays={account.target?.apiKeyOf?.scope === 'org'}
      review={review}
      onChangeAccount={props.onChangeAccount}
    />
  )
  const note = (
    <>
      <SessionOperations
        teamId={account.teamId}
        chatId={account.chatId}
        taskId={account.sessionId}
      />
      {(managed || customer) && (
        <CloudComposer
          teamId={account.teamId}
          summary={summary}
          managed={managed}
          issue={issue}
          running={running}
          retry={query.isError ? () => void refetch() : undefined}
          dialog={dialog?.kind}
          review={review}
          close={() => setDialog(undefined)}
          onAccepted={() => {
            if (pending.current) pending.current.accepted = true
          }}
        />
      )}
    </>
  )

  return { note, usage, send, issue, afterDecision }
}
