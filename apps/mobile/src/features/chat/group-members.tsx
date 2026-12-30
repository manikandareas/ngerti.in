import { UserPlus, MoreHorizontal, Check } from 'lucide-react-native'
import { useState } from 'react'
import { Alert, View } from 'react-native'

import { useConversations, useSession } from '../../api/hooks'
import { keys, queryClient } from '../../api/queries'
import { servers } from '../../api/servers'
import { copy } from '../../copy'
import { IconButton } from '../../kit/buttons'
import { Face } from '../../kit/face'
import { Icon } from '../../kit/icon'
import { Row, ActionRow } from '../../kit/rows'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'

import { faceOf, isBot } from './bots'
import { pathOf } from './read'

import type { Chat, Member } from './types'

export function GroupMembers({
  chat,
  owner,
  go,
}: {
  chat: Chat
  owner?: boolean
  go: (route: `/${string}`) => void
}) {
  const [adding, toggle] = useState(false)
  const [busy, setBusy] = useState(false)
  const session = useSession()
  const words = copy().mobile
  const { data } = useConversations()
  const available =
    data?.filter(
      (b) =>
        b.isOwner && isBot(b) && !b.archivedAt && !chat.members.some((m) => m.id === b.sessionId),
    ) ?? []

  async function change(action: 'add' | 'remove' | 'lead', bot: string | null) {
    if (!session || busy) return
    if (session.server !== servers.active()) return
    setBusy(true)
    const { server, api } = session
    const path = (suffix: string) =>
      `${pathOf(chat.id, suffix)}?teamId=${encodeURIComponent(server.teamId)}`

    try {
      if (action === 'lead') await api.send('PATCH', path('/lead'), { leadAgentSessionId: bot })
      else if (action === 'add') await api.send('POST', path('/agents'), { sessionId: bot })
      else if (bot) await api.send('DELETE', path(`/agents/${encodeURIComponent(bot)}`))
      toggle(false)
    } catch {
      snack.show({ text: copy().common.failed })
    } finally {
      await Promise.all(
        [keys.conversations(server.id, server.teamId), keys.conversation(server.id, chat.id)].map(
          (queryKey) => queryClient.invalidateQueries({ queryKey }),
        ),
      )
      setBusy(false)
    }
  }
  const cancel = { text: copy().common.cancel, style: 'cancel' as const }
  const edit = (m: Member) =>
    Alert.alert(m.name, words.groupHelp, [
      ...(owner
        ? [
            {
              text: m.lead ? words.automatic : words.lead,
              onPress: () => void change('lead', m.lead ? null : m.id),
            },
          ]
        : []),
      { text: words.removeBot, style: 'destructive', onPress: () => void change('remove', m.id) },
      cancel,
    ])

  return (
    <View>
      <T className="px-5 py-2 text-[14px] text-secondary">{words.groupHelp}</T>
      {chat.members.map((m) => (
        <Row
          key={m.id}
          lead={<Face of={m.face} size={36} />}
          title={m.name}
          note={m.lead ? words.lead : undefined}
          end={
            chat.canWrite && (owner || m.mine) ? (
              <IconButton
                icon={MoreHorizontal}
                disabled={busy}
                label={`${words.manageGroup} ${m.name}`}
                onPress={() => edit(m)}
              />
            ) : undefined
          }
          onPress={() => go(`/bot/${m.id}`)}
        />
      ))}
      {chat.canWrite && !!available.length && (
        <ActionRow title={words.addBot} icon={UserPlus} onPress={() => toggle(!adding)} />
      )}
      {adding &&
        available.map((b) => (
          <Row
            key={b.sessionId}
            lead={<Face of={faceOf(b)} size={32} />}
            title={b.title}
            end={<Icon of={Check} size={17} />}
            onPress={() =>
              Alert.alert(b.title, words.confirmAdd, [
                cancel,
                { text: words.addBot, onPress: () => void change('add', b.sessionId) },
              ])
            }
          />
        ))}
    </View>
  )
}
