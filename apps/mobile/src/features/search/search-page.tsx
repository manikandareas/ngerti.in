// One field over Bots, chats, Tasks and the pages of the account.
import { useRouter } from 'expo-router'
import { Clock3, Code2, ListChecks } from 'lucide-react-native'
import { useDeferredValue, useState } from 'react'
import { View } from 'react-native'

import { useConversations } from '../../api/hooks'
import { copy } from '../../copy'
import { Face, Faces } from '../../kit/face'
import { Icon } from '../../kit/icon'
import { Page } from '../../kit/page'
import { Press } from '../../kit/press'
import { Heading, Row } from '../../kit/rows'
import { SearchField } from '../../kit/search-field'
import { Empty } from '../../kit/state'
import { T } from '../../kit/text'
import { PageRow, PAGES } from '../account/account-page'
import { botOfChat, chatWith, faceOf, facesOf, isBot } from '../chat/bots'

import { useFind } from './find'
import { useRecent } from './recent'

import type { PageName } from '../account/account-page'

export function Search() {
  const router = useRouter()
  const [text, setText] = useState('')
  const asked = useDeferredValue(text.trim())
  const { bots: named, chats: found, tasks } = useFind(asked)
  // The chat with one Bot is what its own row opens.
  const chats = found.filter((row) => !botOfChat(row))
  const { list: before, remember, clear } = useRecent()
  const rows = useConversations().data ?? []
  // Before anything is asked, each Bot is one tap away.
  const bots = asked ? named : rows.filter((row) => isBot(row) && !row.archivedAt)
  const words = copy().search
  const names = copy().account.pages
  const pages = asked
    ? (Object.keys(PAGES) as PageName[]).filter((name) =>
        names[name].join(' ').toLowerCase().includes(asked.toLowerCase()),
      )
    : []
  const open = (path: `/${string}`) => {
    remember(text)
    router.push(path)
  }
  const nothing = asked && !bots.length && !chats.length && !tasks.length && !pages.length

  return (
    <Page title={words.title}>
      <View className="pt-2">
        <SearchField
          autoFocus
          value={text}
          onChange={setText}
          onSubmit={() => remember(text)}
          label={words.hint}
        />
      </View>
      {!asked && before.length > 0 && (
        <>
          <Heading
            end={
              <Press onPress={clear} hitSlop={12} className="justify-center">
                <T className="text-[15px] text-tertiary">{words.clear}</T>
              </Press>
            }
          >
            {words.recent}
          </Heading>
          {before.map((word) => (
            <Row
              key={word}
              lead={<Icon of={Clock3} size={20} className="text-tertiary" />}
              title={word}
              end={null}
              onPress={() => setText(word)}
            />
          ))}
        </>
      )}
      {bots.length > 0 && <Heading>{words.bots}</Heading>}
      {bots.map((row) => (
        <Row
          key={row.sessionId}
          lead={<Face of={faceOf(row)} />}
          title={row.title}
          onPress={() => open(`/chat/${chatWith(row.sessionId, rows)}`)}
        />
      ))}
      {chats.length > 0 && <Heading>{words.chats}</Heading>}
      {chats.map((row) => (
        <Row
          key={row.sessionId}
          lead={<Faces of={facesOf(row)} />}
          title={row.title}
          onPress={() => open(`/chat/${row.sessionId}`)}
        />
      ))}
      {tasks.length > 0 && <Heading>{words.tasks}</Heading>}
      {tasks.map((row) => (
        <Row
          key={row.sessionId}
          lead={
            <View className="size-12 items-center justify-center rounded-[14px] bg-surface-sunken">
              <Icon of={row.workspace?.projectId ? Code2 : ListChecks} className="text-secondary" />
            </View>
          }
          title={row.title}
          onPress={() => open(`/chat/${row.sessionId}`)}
        />
      ))}
      {pages.length > 0 && <Heading>{words.pages}</Heading>}
      {pages.map((name) => (
        <PageRow key={name} name={name} />
      ))}
      {nothing ? <Empty>{words.none}</Empty> : null}
    </Page>
  )
}
