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
import { snack } from '../../kit/snack'
import { Empty } from '../../kit/state'
import { T } from '../../kit/text'
import { botOf, byId, chatWith, faceOf, needsSetup } from '../chat/bots'
import { SetupBot } from '../chat/setup-bot'

import { give, newTask } from './new-task'
import { crew } from './who'

import type { Start } from './new-task'
import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { Outgoing } from '../chat/types'

export function TaskSheet() {
  const sheet = useSyncExternalStore(newTask.subscribe, newTask.now)

  return (
    <BottomSheet open={sheet.open} title={copy().talk.title} onClose={newTask.close}>
      <Compose key={sheet.key} text={sheet.text} to={sheet.to} note={sheet.note} />
    </BottomSheet>
  )
}

export function Compose({
  text: start = '',
  to,
  note,
  share,
}: Start & {
  share?: {
    files: Outgoing['files']
    send: (bot: string, rows: AgentConversation[], text: string) => Promise<void>
  }
}) {
  const router = useRouter()
  const rows = useConversations().data ?? []
  const quiet = useCSSVariable('--color-tertiary') as string
  const [text, setText] = useState(start)
  const [sending, setSending] = useState(false)
  // `to` may be a chat, or a Task of the Bot.
  const from = rows.find(({ sessionId }) => sessionId === to)
  const [meant] = useState(() => from && botOf(from, byId(rows))?.sessionId)
  const [picked, pick] = useState(meant)
  // Whom it is meant for comes first, where the row starts.
  const bots = crew(rows).sort(
    (a, b) => Number(b.sessionId === meant) - Number(a.sessionId === meant),
  )
  const selected = bots.find(({ sessionId }) => sessionId === picked)
  const bot = selected ?? bots.at(0)
  const words = copy().talk

  if (!bot) return <Empty>{words.nobody}</Empty>
  const recipient = share ? selected : bot
  const hint = recipient ? words.what(recipient.title) : words.who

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
          const on = one === recipient

          return (
            <Press
              key={one.sessionId}
              disabled={sending}
              haptic
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={one.title}
              onPress={() => {
                pick(one.sessionId)
                if (!share) newTask.keep(text, one.sessionId)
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
      {share?.files.map(({ uri, fileName }) => (
        <T key={uri}>{fileName}</T>
      ))}
      <TextInput
        autoFocus={!share}
        editable={!sending}
        multiline
        value={text}
        onChangeText={(next) => {
          setText(next)
          if (!share) newTask.keep(next, bot.sessionId)
        }}
        accessibilityLabel={hint}
        placeholder={hint}
        placeholderTextColor={quiet}
        textAlignVertical="top"
        className="max-h-[220px] min-h-[104px] font-sans text-[21px] leading-[28px] text-primary"
      />
      {recipient && needsSetup(recipient) ? (
        <SetupBot
          id={share ? undefined : chatWith(recipient.sessionId, rows)}
          bot={recipient.sessionId}
          message={text}
          onSent={() => {
            newTask.keep('', recipient.sessionId)
            newTask.close()
            router.push(`/chat/${chatWith(recipient.sessionId, rows)}`)
          }}
        />
      ) : (
        <BigButton
          disabled={sending || !recipient || (!text.trim() && !share?.files.length)}
          onPress={async () => {
            if (sending) return
            if (share) {
              if (selected) {
                setSending(true)
                await share.send(selected.sessionId, rows, text.trim())
                setSending(false)
              }

              return
            }
            // The button stays on screen while the sheet leaves.
            if (!newTask.now().open) return
            const chat = await give(bot.sessionId, rows, text.trim()).catch(() => undefined)

            if (!chat) return snack.show({ text: copy().chat.notSent })

            haptics.success()
            newTask.keep('', bot.sessionId)
            newTask.close()
            router.push(`/chat/${chat}`)
          }}
        >
          {sending ? copy().chat.sending : recipient ? words.to(recipient.title) : words.who}
        </BigButton>
      )}
    </View>
  )
}
