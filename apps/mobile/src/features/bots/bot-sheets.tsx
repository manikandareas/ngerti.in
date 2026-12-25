// Changing a Bot: its name, its face, its instructions, and putting it away.
import { useRouter } from 'expo-router'
import { Archive, Dices, PenLine } from 'lucide-react-native'
import { useRef, useState } from 'react'
import { Alert, TextInput, View } from 'react-native'
import { useCSSVariable } from 'uniwind'

import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { haptics } from '../../kit/haptics'
import { ActionRow } from '../../kit/rows'
import { BottomSheet } from '../../kit/sheet'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'

import { archiveBot, setFace } from './bots'
import { shuffle } from './recipe'

import type { BotPage } from './bots'

/** Says so when the server did not take a change. `true` when it did. */
export async function told(change: Promise<string | undefined>, said?: string): Promise<boolean> {
  const failed = await change

  haptics[failed ? 'warning' : 'success']()
  if (failed) snack.show({ text: copy().bot.failed })
  else if (said) snack.show({ text: said })

  return !failed
}

export function More({
  bot,
  open,
  onChoose,
}: {
  bot: BotPage
  open: boolean
  onChoose: (sheet: 'name' | null) => void
}) {
  const router = useRouter()
  const words = copy().bot
  const { avatar: before, photo } = bot.face
  // The system shows one sheet at a time, so the next one waits for this one to leave.
  const renames = useRef(false)
  const reshuffle = () =>
    void told(setFace(bot.id, shuffle())).then((done) => {
      if (!done) return
      // The server keeps no photo that is not worn, so it cannot be put back.
      snack.show({
        text: words.newFace,
        undo: photo ? undefined : () => void told(setFace(bot.id, before)),
      })
    })
  const askShuffle = () =>
    Alert.alert(words.dropPhotoTitle(bot.name), words.dropPhotoNote, [
      { text: copy().common.cancel, style: 'cancel' },
      { text: words.shuffle, style: 'destructive', onPress: reshuffle },
    ])
  const archive = () =>
    Alert.alert(words.archiveTitle(bot.name), words.archiveNote, [
      { text: copy().common.cancel, style: 'cancel' },
      {
        text: words.archive,
        style: 'destructive',
        onPress: () => {
          onChoose(null)
          void told(archiveBot(bot.id), words.archived(bot.name)).then((done) => {
            if (done) router.dismissTo('/')
          })
        },
      },
    ])

  return (
    <BottomSheet
      open={open}
      title={bot.name}
      onClose={() => onChoose(null)}
      onGone={() => {
        if (renames.current) onChoose('name')
        renames.current = false
      }}
    >
      <ActionRow
        icon={PenLine}
        title={words.rename}
        onPress={() => {
          renames.current = true
          onChoose(null)
        }}
      />
      <ActionRow
        icon={Dices}
        title={words.shuffle}
        onPress={() => {
          onChoose(null)
          ;(photo ? askShuffle : reshuffle)()
        }}
      />
      {bot.canArchive && (
        <ActionRow danger icon={Archive} title={words.archive} onPress={archive} />
      )}
    </BottomSheet>
  )
}

type Words = {
  title: string
  about?: string
  start: string
  max: number
  long?: boolean
  onSave: (text: string) => Promise<boolean>
  onClose: () => void
}

/** One piece of text to change. It stays open, with the words, until the server took them. */
export const WordsSheet = ({ open, ...rest }: Words & { open: boolean }) => (
  <BottomSheet open={open} title={rest.title} onClose={rest.onClose}>
    <WordsForm {...rest} />
  </BottomSheet>
)

/** Inside the sheet, so each opening starts from what is saved. */
function WordsForm({ title, about, start, max, long = false, onSave, onClose }: Words) {
  const hint = useCSSVariable('--color-tertiary') as string
  const [text, setText] = useState(start)
  const [busy, setBusy] = useState(false)
  const next = text.trim()

  async function save() {
    setBusy(true)
    if (await onSave(next)) onClose()
    setBusy(false)
  }

  return (
    <View className="gap-4 px-6 pb-2">
      {about && <T className="leading-snug text-secondary">{about}</T>}
      <TextInput
        value={text}
        onChangeText={setText}
        autoFocus
        multiline={long}
        maxLength={max}
        accessibilityLabel={title}
        placeholder={title}
        placeholderTextColor={hint}
        textAlignVertical={long ? 'top' : 'center'}
        className={`rounded-[18px] bg-surface-sunken px-4 py-3 text-primary ${
          long ? 'max-h-[260px] min-h-[140px] text-[17px] leading-snug' : 'min-h-14 text-[21px]'
        }`}
      />
      <BigButton
        disabled={busy || next === start.trim() || (!long && !next)}
        onPress={() => void save()}
      >
        {copy().bot.save}
      </BigButton>
    </View>
  )
}
