import { Check, Cpu } from 'lucide-react-native'
import { useState } from 'react'
import { View } from 'react-native'

import { useConversations, useSession, useTeamQuery } from '../../api/hooks'
import { keys, queryClient } from '../../api/queries'
import { servers } from '../../api/servers'
import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { Icon } from '../../kit/icon'
import { Ready } from '../../kit/page'
import { Press } from '../../kit/press'
import { ProviderIcon } from '../../kit/provider-icon'
import { Heading, Row } from '../../kit/rows'
import { BottomSheet } from '../../kit/sheet'
import { T } from '../../kit/text'
import { canStartBot, useComputers } from '../account/computers'
import { keyOf } from '../account/query'
import { pathOf } from '../chat/read'

import type { ConversationMoveCheck } from '../../../../web/src/api/project-moves'
import type { SessionConfigState } from '../../../../web/src/api/session-config-types'

export function RuntimeButton({ id }: { id: string }) {
  const [open, setOpen] = useState(false)
  const row = useConversations().data?.find((r) => r.sessionId === id)

  if (!row || !(row.canManage ?? row.isOwner)) return null

  return (
    <>
      <Press
        className="size-11 items-center justify-center"
        accessibilityLabel={copy().mobile.chooseRuntime}
        onPress={() => setOpen(true)}
      >
        {row.agentRuntime ? <ProviderIcon of={row.agentRuntime} size={19} /> : <Icon of={Cpu} />}
      </Press>
      <RuntimeSheet id={id} open={open} onClose={() => setOpen(false)} />
    </>
  )
}

export function RuntimeSheet({
  id,
  open,
  onClose,
}: {
  id: string
  open: boolean
  onClose: () => void
}) {
  const session = useSession()

  return (
    <BottomSheet open={open} title={copy().mobile.runtime} onClose={onClose}>
      {open && session && <Choices key={session.server.id} id={id} onClose={onClose} />}
    </BottomSheet>
  )
}

type Move = { runtimeId: string; impact: NonNullable<ConversationMoveCheck['impact']> }

function Choices({ id, onClose }: { id: string; onClose: () => void }) {
  const session = useSession()
  const computers = useComputers()
  const conversations = useConversations()
  const row = conversations.data?.find((c) => c.sessionId === id)
  const model = useTeamQuery({
    key: keyOf('model', id),
    enabled: !!row?.runtimeId,
    read: (api, teamId) => api.get<SessionConfigState>(pathOf(id, '/model-config'), { teamId }),
  })
  const [move, review] = useState<Move>()
  const [busy, setBusy] = useState(false)
  const [problem, show] = useState('')
  const words = copy().mobile
  const option =
    model.data?.status === 'ready' || model.data?.status === 'dormant'
      ? model.data.options.find((o) => o.kind === 'model')
      : undefined
  const available = computers.rows.filter(
    (c) => c.awake && (!row?.workspace?.computer || row.workspace.computer.deviceId === c.id),
  )
  const runtimes = available.flatMap((c) =>
    c.runtimes.filter((r) => canStartBot(r.signIn)).map((r) => ({ ...r, computer: c.name })),
  )

  async function choose(runtimeId: string, value?: string) {
    if (!session || busy || servers.active() !== session.server) return
    const { api, server } = session
    const { teamId } = server
    const query = `?teamId=${encodeURIComponent(teamId)}`

    show('')
    setBusy(true)
    try {
      if (value !== undefined) {
        if (!option || runtimeId !== row?.runtimeId) return
        if (value !== option.currentValue)
          await api.send('PATCH', pathOf(id, '/model-config') + query, {
            configId: option.id,
            value,
          })
      } else if (runtimeId === row?.runtimeId) {
        onClose()

        return
      } else if (move?.runtimeId === runtimeId) {
        await api.send('POST', pathOf(id, '/runtime') + query, {
          runtimeId,
          mode: 'history',
          revision: move.impact.revision,
        })
      } else {
        const { impact, losing, projectDestination } = await api.get<ConversationMoveCheck>(
          pathOf(id, '/runtime-move'),
          { teamId, runtimeId },
        )

        // A project transfer or a change of computer access requires the desktop review.
        if (!impact?.revision || losing.length || projectDestination) show(words.moveElsewhere)
        else review({ runtimeId, impact })

        return
      }
      await Promise.all([
        conversations.refetch(),
        queryClient.invalidateQueries({ queryKey: keys.conversation(server.id, id) }),
        queryClient.invalidateQueries({ queryKey: keyOf('model', id)(server.id, teamId) }),
      ])
      if (servers.active() === server) onClose()
    } catch {
      review(undefined)
      show(copy().common.failed)
    } finally {
      setBusy(false)
    }
  }

  if (move) {
    const { impact } = move

    return (
      <View className="gap-3 px-5">
        <T className="text-[18px] font-semibold">
          {[impact.from, impact.to].filter(Boolean).join(' → ')}
        </T>
        <T>
          {[impact.computer, words.billing[impact.billing], impact.account]
            .filter(Boolean)
            .join(' · ')}
        </T>
        <T className="text-secondary">{words.moving}</T>
        {!!(impact.children || impact.routines) && (
          <T>{words.affected(impact.children ?? 0, impact.routines ?? 0)}</T>
        )}
        <BigButton disabled={busy} onPress={() => void choose(move.runtimeId)}>
          {words.move}
        </BigButton>
        <BigButton tone="quiet" disabled={busy} onPress={() => review(undefined)}>
          {copy().common.back}
        </BigButton>
      </View>
    )
  }

  const check = (active: boolean) => (active ? <Icon of={Check} className="text-link" /> : null)

  return (
    <>
      <Ready status={computers.status} onRetry={() => void computers.refetch()}>
        {runtimes.map((r) => (
          <Row
            key={r.id}
            title={r.name}
            note={r.computer}
            lead={<ProviderIcon of={r.provider} />}
            end={check(r.id === row?.runtimeId)}
            onPress={busy ? undefined : () => void choose(r.id)}
          />
        ))}
        {!runtimes.length && <T className="px-5 pb-3 text-secondary">{copy().newBot.noAgent}</T>}
      </Ready>
      {option && row?.runtimeId && (
        <>
          <Heading>{words.model}</Heading>
          {option.options.map((m) => (
            <Row
              key={m.value}
              title={m.name}
              note={m.description}
              end={check(m.value === option.currentValue)}
              onPress={busy ? undefined : () => void choose(row.runtimeId!, m.value)}
            />
          ))}
        </>
      )}
      {!!problem && <T className="px-5 py-3 text-status-danger">{problem}</T>}
    </>
  )
}
