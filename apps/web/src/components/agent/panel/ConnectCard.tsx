import { useContext, useRef, useState } from 'react'

import { useTeamRole } from '../../../hooks/useTeamRole'
import { openMarketplace } from '../../../views/cloud/marketplace'
import { TeamHomeBindFlow } from '../../../views/cloud/team-home-bind-flow'

import { boundAfterConnect } from './boundAfterConnect'
import { ChoiceCard } from './ChoiceCard'
import { ConnectCardContext } from './connectCardContext'
import {
  connectBlock,
  connectRowStatus,
  decisionRequestId,
  parseChoiceRequest,
  parseConnectRequest,
  parseSecretRequest,
  composioChoice,
  withConnectIds,
} from './connectCardModel'
import { ConnectHeader, ConnectRow } from './ConnectCardRows'
import { allCredentialAccess } from './credentialAccess'
import { cardAnswerState } from './replyTarget'
import { SecretCard } from './SecretCard'
import { SkillImportCard } from './SkillImportCard'
import { ToolPartView } from './ToolPartView'
import { isDecisionFailed } from './toolRuns'

import type { CardProvider, ConnectPhase, ConnectRowStatus } from './connectCardModel'
import type { ToolPart } from './parts'
import type { DecisionCardRef } from './replyTarget'
import type { AgentCredentialOptions, AgentCredentialSelection } from '../../../api'
import type { TeamHomeBindFlowHandle } from '../../../views/cloud/team-home-bind-flow'

type Fresh = { forOptions: AgentCredentialOptions; options: AgentCredentialOptions }

export function ConnectCard({
  toolCallId,
  teamId,
  providers,
  reason,
  personal = false,
  canAct,
}: {
  toolCallId: string
  teamId?: string
  providers: CardProvider[]
  reason: string
  /** It asks for the member's own credential: only selecting that answers it, never a team binding. */
  personal?: boolean
  /** The latest reply and no turn running: only then can the card act. */
  canAct: boolean
}) {
  const ctx = useContext(ConnectCardContext)
  const credentials = ctx?.credentials
  const role = useTeamRole(teamId)
  const [phase, setPhase] = useState<ConnectPhase>('idle')
  // Options fetched right after a bind, used until the panel's own copy refreshes.
  const [fresh, setFresh] = useState<Fresh | null>(null)
  const bindFlowRef = useRef<TeamHomeBindFlowHandle>(null)
  const activeRef = useRef<{ provider: 'instabox'; before: AgentCredentialSelection } | null>(null)
  const boundRef = useRef(false)
  const interactive = Boolean(credentials && teamId && canAct)
  const options =
    credentials && (fresh?.forOptions === credentials.options ? fresh.options : credentials.options)
  const available = options && allCredentialAccess(options)
  const statusOf = (provider: CardProvider): ConnectRowStatus => {
    if (!credentials || !available) return 'idle'

    return provider === 'instabox'
      ? connectRowStatus(provider, phase, credentials.value, available)
      : composioChoice(provider, personal, credentials.value, options?.composioConnections).status
  }

  function connect(provider: CardProvider) {
    if (provider !== 'instabox') {
      openMarketplace(provider, teamId)

      return
    }
    if (!credentials || !available) return
    activeRef.current = { provider, before: available }
    boundRef.current = false
    setPhase('connecting')
    bindFlowRef.current?.openIntegration(provider)
  }

  function onBound() {
    const active = activeRef.current

    if (!active || !teamId || !credentials) return
    boundRef.current = true
    void boundAfterConnect(teamId, active.provider, active.before)
      .then((found) => {
        if (!found) {
          setPhase('error')

          return
        }
        setFresh({ forOptions: credentials.options, options: found.options })
        if (found.ids.length > 0) {
          credentials.onChange(withConnectIds(credentials.value, active.provider, found.ids))
        }
        setPhase('idle')
      })
      .catch(() => setPhase('error'))
  }

  function onDialogsClosed() {
    const active = activeRef.current

    activeRef.current = null
    if (active && !boundRef.current) setPhase('cancelled')
  }

  function use(provider: CardProvider) {
    if (!credentials || !available) return
    if (provider === 'instabox') {
      const ids = available.instaboxAccountIds

      if (ids.length === 1) credentials.onChange(withConnectIds(credentials.value, provider, ids))

      return
    }
    const { id } = composioChoice(
      provider,
      personal,
      credentials.value,
      options?.composioConnections,
    )

    if (id)
      credentials.onChange({
        ...credentials.value,
        composioConnectionIds: [...(credentials.value.composioConnectionIds ?? []), id],
      })
  }

  return (
    <div
      data-tool-call-id={toolCallId}
      data-decision-question={reason || undefined}
      className="chat-ask decision-folder"
    >
      <ConnectHeader providers={providers} reason={reason} />
      <ul>
        {providers.map((provider) => (
          <ConnectRow
            key={provider}
            provider={provider}
            status={statusOf(provider)}
            interactive={interactive}
            blocked={connectBlock(provider, role)}
            onConnect={() => connect(provider)}
            onUse={() => use(provider)}
          />
        ))}
      </ul>
      {interactive && teamId && providers.includes('instabox') && (
        <TeamHomeBindFlow
          ref={bindFlowRef}
          teamId={teamId}
          addIntegrationOpen={false}
          onChanged={onBound}
          onDialogsClosed={onDialogsClosed}
        />
      )}
    </div>
  )
}

/** A user decision: a Connect card when it lists `providers`, a secure input card when it names a `secretName`, else its question card; the plain tool row until the input parses. */
export function DecisionToolPart({
  part,
  now,
  teamId,
  canAct,
  canReply,
}: {
  part: ToolPart
  now: number
  teamId?: string
  /** The latest idle reply. */
  canAct: boolean
  canReply: boolean
}) {
  const ctx = useContext(ConnectCardContext)
  const openQuestions = ctx?.openQuestions
  const failed = isDecisionFailed(part)
  const connect = failed ? null : parseConnectRequest(part.input)
  const secret = failed || connect ? null : parseSecretRequest(part.input)
  const choice = failed || connect || secret ? null : parseChoiceRequest(part.input)
  const requestId = decisionRequestId(part.output)
  const state = (card: Omit<DecisionCardRef, 'toolCallId' | 'requestId'>) =>
    cardAnswerState({ toolCallId: part.toolCallId, requestId, ...card }, openQuestions, {
      latestIdle: canAct,
      canReply,
    })

  const review = openQuestions?.find((entry) => entry.id === part.toolCallId && entry.skillImport)

  if (review?.skillImport) {
    return (
      <SkillImportCard
        key={review.id}
        review={review.skillImport}
        source={ctx?.source}
        disabled={!canReply || !ctx?.answer}
        onAnswer={async (skillInstall) => {
          const accepted = await ctx?.answer?.(
            { skillInstall },
            { toolCallId: review.id, question: review.question },
          )

          return accepted !== false
        }}
      />
    )
  }
  if (connect) {
    return (
      <ConnectCard
        toolCallId={part.toolCallId}
        teamId={teamId}
        providers={connect.providers}
        reason={connect.reason}
        personal={connect.personal}
        canAct={state({ question: connect.reason }) === 'open'}
      />
    )
  }
  if (secret) {
    return (
      <SecretCard
        {...secret}
        toolCallId={part.toolCallId}
        requestId={requestId}
        state={state({ question: secret.reason, secretName: secret.name })}
      />
    )
  }
  if (choice) {
    return (
      <ChoiceCard
        {...choice}
        toolCallId={part.toolCallId}
        canAct={state({ question: choice.question, options: choice.options }) === 'open'}
      />
    )
  }

  return <ToolPartView part={part} now={now} />
}
