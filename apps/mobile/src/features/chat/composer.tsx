// Where a message is written. Nothing typed or picked here is lost before the outbox has it.
import { ArrowUp, FileText, ListPlus, Mic, Plus, Square, X } from 'lucide-react-native'
import { useImperativeHandle, useRef, useState } from 'react'
import { ActivityIndicator, Image, ScrollView, TextInput, View } from 'react-native'
import { useCSSVariable } from 'uniwind'

import { copy } from '../../copy'
import { IconButton } from '../../kit/buttons'
import { Face } from '../../kit/face'
import { haptics } from '../../kit/haptics'
import { Icon } from '../../kit/icon'
import { Press } from '../../kit/press'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'

import { textOf } from './blocks'
import { useDictation } from './dictation'
import { isPicture } from './picture'
import { plain } from './plain'

import type { Member, Outgoing, Post } from './types'
import type { Ref } from 'react'
import type { TextInputInstance } from 'react-native'

export type ComposerHandle = {
  attach: (files: Outgoing['files']) => void
  mention: () => void
  focus: () => void
}

type Draft = { text: string; files: Outgoing['files'] }

const EMPTY: Draft = { text: '', files: [] }
// What was being written stays with its chat while the app runs.
const unsent = new Map<string, Draft>()

export function forgetDrafts(server: string) {
  for (const key of unsent.keys()) if (key.startsWith(`${server}/`)) unsent.delete(key)
}

/** The `@na` a person is typing at the end, or null. */
export const mentionAt = (text: string): string | null =>
  /(?:^|\s)@([^\s@]*)$/.exec(text)?.[1] ?? null

/** Whom a finished message names. `@Mochi` does not name a Bot called Mo. */
export const namedIn = (text: string, members: readonly Pick<Member, 'id' | 'name'>[]): string[] =>
  members
    .filter(({ name }) =>
      text
        .split(`@${name}`)
        .slice(1)
        .some((rest) => !/^[\p{L}\p{N}]/u.test(rest)),
    )
    .map(({ id }) => id)

export function replyTo(post: Post) {
  const words = copy().chat

  return {
    id: post.id,
    author: post.mine ? words.you : (post.sender?.name ?? ''),
    text: plain(textOf(post.parts)).slice(0, 200) || words.file,
  }
}

export function Composer({
  ref,
  autoFocus,
  chatId,
  hint,
  members,
  reply,
  busy,
  runtime,
  onAdd,
  onClearReply,
  onSend,
  onSteer,
}: {
  ref: Ref<ComposerHandle>
  autoFocus?: boolean
  chatId: string
  /** What the empty field says: whom the message goes to. */
  hint: string
  /** Whom `@` can name. Empty outside a group. */
  members: readonly Member[]
  reply?: { author: string; text: string }
  /** The message waits for the current reply of a Task to end. */
  busy: boolean
  runtime?: React.ReactNode
  onAdd: () => void
  onClearReply: () => void
  onSend: (message: Pick<Outgoing, 'text' | 'files' | 'mentions'>) => Promise<void>
  /** Holding the button sends the words into the current reply. */
  onSteer?: (text: string) => Promise<void>
}) {
  const input = useRef<TextInputInstance>(null)
  const [sending, setSending] = useState(false)
  const [draft, keep] = useState(() => unsent.get(chatId) ?? EMPTY)
  const quiet = useCSSVariable('--color-tertiary') as string
  const words = copy().chat
  const { text, files } = draft
  const typed = members.length > 0 ? mentionAt(text) : null
  const named =
    typed === null
      ? []
      : members.filter(({ name }) => name.toLowerCase().startsWith(typed.toLowerCase()))
  const ready = text.trim() !== '' || files.length > 0
  const setDraft = (next: Draft) => {
    keep(next)
    if (next.text || next.files.length) unsent.set(chatId, next)
    else unsent.delete(chatId)
  }

  const { dictating, dictate } = useDictation(members, (speech) =>
    setDraft({ text: [text, speech].filter(Boolean).join(' '), files }),
  )

  useImperativeHandle(ref, () => ({
    attach: (more) => setDraft({ text, files: [...files, ...more] }),
    mention: () => {
      setDraft({ text: text && !/\s$/.test(text) ? `${text} @` : `${text}@`, files })
      input.current?.focus()
    },
    focus: () => input.current?.focus(),
  }))

  async function send() {
    if (sending) return
    const said = text.trim()

    setSending(true)
    try {
      await onSend({ text: said, files, mentions: namedIn(said, members) })
      if (unsent.get(chatId) === draft) setDraft(EMPTY)
    } catch {
      snack.show({ text: files.length ? words.pickFailed : words.notSent })
    } finally {
      setSending(false)
    }
  }
  const steer =
    onSteer &&
    (() => {
      haptics.threshold()
      // Refused words stay in the field.
      void onSteer(text.trim()).then(
        () => setDraft(EMPTY),
        () => undefined,
      )
    })

  return (
    <View className="px-4">
      {!dictating && named.length > 0 && (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="always"
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="gap-2"
          className="mb-2 grow-0"
        >
          {named.map(({ id, name, face }) => (
            <Press
              key={id}
              haptic
              onPress={() =>
                setDraft({ text: `${text.slice(0, text.length - typed!.length)}${name} `, files })
              }
              className="min-h-11 flex-row items-center gap-2 rounded-full bg-surface-sunken pl-1.5 pr-4"
            >
              <Face of={face} size={34} />
              <T className="text-[15px] font-medium">{name}</T>
            </Press>
          ))}
        </ScrollView>
      )}
      {files.length > 0 && (
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="always"
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="gap-2"
          className="mb-2 grow-0"
        >
          {files.map((file) => (
            <Attached
              key={file.uri}
              file={file}
              onDrop={() =>
                !sending &&
                !dictating &&
                setDraft({ text, files: files.filter(({ uri }) => uri !== file.uri) })
              }
            />
          ))}
        </ScrollView>
      )}
      {reply && (
        <View className="mb-2 flex-row items-center rounded-[14px] bg-surface-sunken pl-4">
          <View className="min-w-0 flex-1">
            <T numberOfLines={1} className="text-[13px] font-medium text-secondary">
              {words.replyTo(reply.author)}
            </T>
            <T numberOfLines={1} className="text-[15px] text-secondary">
              {reply.text}
            </T>
          </View>
          <IconButton
            icon={X}
            disabled={sending}
            label={words.cancelReply}
            onPress={onClearReply}
          />
        </View>
      )}
      <View className="flex-row items-end rounded-[28px] border border-line-control/70 bg-surface-sunken p-1">
        <IconButton icon={Plus} disabled={dictating || sending} label={words.add} onPress={onAdd} />
        <TextInput
          ref={input}
          autoFocus={autoFocus}
          multiline
          editable={!dictating && !sending}
          value={text}
          onChangeText={(next) => setDraft({ text: next, files })}
          accessibilityLabel={hint}
          placeholder={hint}
          placeholderTextColor={quiet}
          className="max-h-32 min-h-11 min-w-0 flex-1 px-1 py-[10px] text-[16px] leading-[23px] text-primary"
        />
        {!dictating && runtime}
        {ready && !dictating && !sending && (
          <IconButton icon={Mic} label={copy().mobile.dictate} onPress={() => void dictate()} />
        )}
        {sending ? (
          <ActivityIndicator accessibilityLabel={words.sending} className="size-11" />
        ) : dictating || !ready ? (
          <IconButton
            filled
            icon={dictating ? Square : Mic}
            label={dictating ? copy().mobile.finish : copy().mobile.dictate}
            onPress={() => void dictate()}
          />
        ) : (
          <Press
            onPress={() => {
              haptics.select()
              void send()
            }}
            onLongPress={steer}
            accessibilityLabel={busy ? words.queue : words.send}
            accessibilityActions={steer && [{ name: 'steer', label: words.steerNow }]}
            onAccessibilityAction={steer}
            hitSlop={3}
            className="m-[3px] size-[38px] items-center justify-center rounded-full bg-action-primary"
          >
            <Icon of={busy ? ListPlus : ArrowUp} className="text-inverse" />
          </Press>
        )}
      </View>
    </View>
  )
}

function Attached({ file, onDrop }: { file: Outgoing['files'][number]; onDrop: () => void }) {
  const label = copy().chat.dropFile(file.fileName)

  if (isPicture(file))
    return (
      <View>
        <Image
          resizeMethod="resize"
          source={{ uri: file.uri }}
          accessibilityIgnoresInvertColors
          className="size-[72px] rounded-[14px] bg-surface-sunken"
        />
        <Press
          onPress={onDrop}
          accessibilityLabel={label}
          hitSlop={{ left: 12, bottom: 12, top: 6, right: 6 }}
          className="absolute right-1 top-1 size-[26px] items-center justify-center rounded-full bg-black/60"
        >
          <Icon of={X} size={15} className="text-white" />
        </Press>
      </View>
    )

  return (
    <View className="flex-row items-center gap-2 self-end rounded-[14px] bg-surface-sunken pl-3">
      <Icon of={FileText} size={18} className="text-link" />
      <T numberOfLines={1} ellipsizeMode="middle" className="max-w-[180px] text-[15px]">
        {file.fileName}
      </T>
      <IconButton icon={X} label={label} tone="text-tertiary" onPress={onDrop} />
    </View>
  )
}
