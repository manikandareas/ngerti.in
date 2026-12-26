import { useRouter } from 'expo-router'
import { Bot, Check, MessageCircle, Send, Users } from 'lucide-react-native'
import { useRef, useState } from 'react'
import { View } from 'react-native'

import { useConversations, useSession } from '../../api/hooks'
import { servers } from '../../api/servers'
import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { Face } from '../../kit/face'
import { Icon } from '../../kit/icon'
import { ActionRow, Heading, Row } from '../../kit/rows'
import { BottomSheet } from '../../kit/sheet'
import { T } from '../../kit/text'
import { faceOf } from '../chat/bots'
import { Field } from '../connect/fields'
import { newTask } from '../talk/new-task'
import { crew } from '../talk/who'

type SheetProps = { open: boolean; onClose: () => void }

export function StartSheet({ open, onClose }: SheetProps) {
  const router = useRouter()
  const [group, setGroup] = useState(false)
  const next = useRef<() => void>(undefined)
  const words = copy()
  const leave = (action: () => void) => {
    next.current = action
    onClose()
  }

  return (
    <BottomSheet
      open={open}
      title={group ? words.mobile.newGroup : words.mobile.start}
      onClose={onClose}
      onGone={() => {
        setGroup(false)
        next.current?.()
        next.current = undefined
      }}
    >
      {group ? (
        <GroupForm onCreated={(id) => leave(() => router.push(`/chat/${id}`))} />
      ) : (
        <>
          <ActionRow icon={Send} title={words.talk.title} onPress={() => leave(newTask.write)} />
          <ActionRow
            icon={MessageCircle}
            title={words.mobile.choose}
            onPress={() => leave(() => router.navigate('/chats'))}
          />
          <ActionRow icon={Users} title={words.mobile.newGroup} onPress={() => setGroup(true)} />
          <ActionRow
            icon={Bot}
            title={words.newBot.title}
            onPress={() => leave(() => router.push('/bot/new'))}
          />
        </>
      )}
    </BottomSheet>
  )
}

export function GroupForm({ onCreated }: { onCreated: (id: string) => void }) {
  const active = useSession()
  const conversations = useConversations()
  const bots = crew(conversations.data ?? [])
  const [name, setName] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const words = copy().mobile

  async function create() {
    if (!active || busy || !name.trim() || !picked.length) return
    if (servers.active() !== active.server) return
    const { api, server } = active
    const query = `?teamId=${encodeURIComponent(server.teamId)}`

    setBusy(true)
    setFailed(false)
    try {
      const { sessionId } = await api.send<{ sessionId: string }>(
        'POST',
        `/agent/channels${query}`,
        { group: true, title: name.trim() },
      )
      const path = `/agent/conversations/${encodeURIComponent(sessionId)}`

      try {
        for (const id of picked) await api.send('POST', `${path}/agents${query}`, { sessionId: id })
      } catch (error) {
        await api
          .send('PATCH', `${path}/archive${query}`, { archived: true })
          .catch(() => undefined)
        throw error
      }
      if (servers.active() === server) onCreated(sessionId)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
      void conversations.refetch()
    }
  }

  return (
    <>
      <View className="px-5">
        <Field
          label={words.groupName}
          placeholder={words.groupName}
          maxLength={120}
          value={name}
          editable={!busy}
          onChangeText={setName}
        />
      </View>
      <Heading>{words.members}</Heading>
      {bots.map((bot) => {
        const id = bot.sessionId
        const checked = picked.includes(id)

        return (
          <Row
            key={id}
            title={bot.title}
            lead={<Face of={faceOf(bot)} size={36} />}
            end={checked ? <Icon of={Check} className="text-link" /> : null}
            onPress={
              busy
                ? undefined
                : () =>
                    setPicked(checked ? picked.filter((other) => other !== id) : [...picked, id])
            }
          />
        )
      })}
      {!bots.length && <T className="px-5 py-3 text-secondary">{copy().talk.nobody}</T>}
      {failed && <T className="px-5 py-2 text-status-danger">{words.groupFailed}</T>}
      <BigButton
        disabled={busy || !name.trim() || !picked.length}
        onPress={() => void create()}
        className="mx-5 mt-4"
      >
        {words.newGroup}
      </BigButton>
    </>
  )
}
