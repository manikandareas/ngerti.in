// A Task in writing: who it is for, and what has to be done.
import { useRouter } from 'expo-router'
import { useState, useSyncExternalStore } from 'react'
import { ScrollView, TextInput, View } from 'react-native'
import { useCSSVariable } from 'uniwind'

import { useConversations } from '../../api/hooks'
import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { Face } from '../../kit/face'
import { haptics } from '../../kit/haptics'
import { Press } from '../../kit/press'
import { BottomSheet } from '../../kit/sheet'
import { Empty } from '../../kit/state'
import { T } from '../../kit/text'
import { botOf, byId, faceOf } from '../chat/bots'

import { give, newTask } from './new-task'
import { crew } from './who'

import type { Start } from './new-task'

export function TaskSheet() {
  const sheet = useSyncExternalStore(newTask.subscribe, newTask.now)

  return (
    <BottomSheet open={sheet.open} title={copy().talk.title} onClose={newTask.close}>
      <Compose key={sheet.key} text={sheet.text} to={sheet.to} note={sheet.note} />
    </BottomSheet>
  )
}

function Compose({ text: start = '', to, note }: Start) {
  const router = useRouter()
  const rows = useConversations().data ?? []
  const quiet = useCSSVariable('--color-tertiary') as string
  const [text, setText] = useState(start)
  // `to` may be a chat, or a Task of the Bot.
  const from = rows.find(({ sessionId }) => sessionId === to)
  const [meant] = useState(() => from && botOf(from, byId(rows))?.sessionId)
  const [picked, pick] = useState(meant)
  // Whom it is meant for comes first, where the row starts.
  const bots = crew(rows).sort(
    (a, b) => Number(b.sessionId === meant) - Number(a.sessionId === meant),
  )
  const bot = bots.find(({ sessionId }) => sessionId === picked) ?? bots.at(0)
  const words = copy().talk

  if (!bot) return <Empty>{words.nobody}</Empty>

  return (
    <View className="gap-4 px-6">
      {note && <T className="text-secondary">{note}</T>}
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="always"
        showsHorizontalScrollIndicator={false}
        accessibilityRole="radiogroup"
        accessibilityLabel={words.who}
        className="-mx-6"
        contentContainerClassName="gap-4 px-6 py-1.5"
      >
        {bots.map((one) => {
          const on = one.sessionId === bot.sessionId

          return (
            <Press
              key={one.sessionId}
              haptic
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={one.title}
              onPress={() => {
                pick(one.sessionId)
                newTask.keep(text, one.sessionId)
              }}
              className="w-[70px] items-center gap-1"
            >
              <View
                className={`rounded-full border-[3px] p-0.5 ${on ? 'border-accent-primary' : 'border-transparent'}`}
              >
                <Face of={faceOf(one)} size={58} />
              </View>
              <T
                numberOfLines={1}
                maxFontSizeMultiplier={1.3}
                className={`text-[13px] ${on ? 'font-semibold' : 'text-secondary'}`}
              >
                {one.title}
              </T>
            </Press>
          )
        })}
      </ScrollView>
      <TextInput
        autoFocus
        multiline
        value={text}
        onChangeText={(next) => {
          setText(next)
          newTask.keep(next, bot.sessionId)
        }}
        accessibilityLabel={words.what(bot.title)}
        placeholder={words.what(bot.title)}
        placeholderTextColor={quiet}
        textAlignVertical="top"
        className="max-h-[220px] min-h-[104px] font-sans text-[21px] leading-[28px] text-primary"
      />
      <BigButton
        disabled={!text.trim()}
        onPress={() => {
          // The button stays on screen while the sheet leaves.
          if (!newTask.now().open) return
          const chat = give(bot.sessionId, rows, text.trim())

          haptics.success()
          newTask.keep('', bot.sessionId)
          newTask.close()
          router.push(`/chat/${chat}`)
        }}
      >
        {words.to(bot.title)}
      </BigButton>
    </View>
  )
}
