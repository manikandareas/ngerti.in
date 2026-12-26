import { useRouter } from 'expo-router'
import { GitCompare } from 'lucide-react-native'

import { copy } from '../../copy'
import { NavBar } from '../../kit/bars'
import { IconButton } from '../../kit/buttons'
import { Face, Faces } from '../../kit/face'
import { useOnline } from '../../kit/use-now'

import type { Chat } from './types'

function noteOf({ kind, members, device }: Chat, online: boolean): string | undefined {
  const words = copy().chat

  if (!online) return words.offline
  if (kind === 'group')
    return members.length ? words.members(members.map(({ name }) => name).join(', ')) : undefined

  return device && (device.online ? words.worksOn(device.name) : words.asleep(device.name))
}

/** Who this chat is with and where they work. `chat` is missing while it is being read. */
export function ChatBar({ id, chat }: { id: string; chat?: Chat }) {
  const router = useRouter()
  const online = useOnline()
  // A group has several; each is opened from its own chat.
  const bot = chat?.kind === 'group' ? undefined : chat?.members[0]

  return (
    <NavBar
      title={chat?.title ?? ''}
      note={chat && noteOf(chat, online)}
      lead={
        chat &&
        (chat.kind === 'group' ? (
          <Faces of={chat.members.map(({ face }) => face)} size={34} />
        ) : (
          chat.members[0] && <Face of={chat.members[0].face} size={34} />
        ))
      }
      onTitle={bot && (() => router.push(`/bot/${bot.id}`))}
      right={
        chat?.code && (
          <IconButton
            icon={GitCompare}
            label={copy().code.changes}
            onPress={() => router.push(`/review/${id}`)}
          />
        )
      }
    />
  )
}
