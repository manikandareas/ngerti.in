// Keep the native input independent of the web view. Typing must not send a props update
// across the bridge for every character.
import { useState } from 'react'
import { ScrollView, TextInput, View } from 'react-native'

import { copy } from '../../copy'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'
import { taskMemory } from '../code/task-memory'

import { KeyRow } from './key-row'
import { encodeKey } from './keys'

import type { Server } from '../../api/servers'

const FIRST = ['git status', 'ls']
const MOST = 6
const typed = taskMemory<string[]>()

export function CommandBar({
  id,
  server,
  enabled,
  hidden,
  ctrl,
  setCtrl,
  raw,
  send,
}: {
  id: string
  server?: Server
  enabled: boolean
  hidden: boolean
  ctrl: boolean
  setCtrl: (held: boolean) => void
  raw: boolean
  send: (data: string) => void
}) {
  const words = copy().terminal
  const [draft, setDraft] = useState('')
  const [recent, setRecent] = useState(() => typed.get(server, id) ?? FIRST)

  // A failed reattachment may offer a new shell. Keep the unsent line, never run it on reconnect.
  if (hidden) return null

  function run(command: string) {
    if (!enabled) return
    send(`${command}\r`)
    setDraft('')
    if (!command.trim()) return
    const next = [command, ...recent.filter((one) => one !== command)].slice(0, MOST)

    if (server) typed.set(server, id, next)
    setRecent(next)
  }

  function press(key: string) {
    if (key === 'ctrl') return setCtrl(!ctrl)
    if (/^[/|~-]$/.test(key) && !ctrl && !raw) return setDraft(draft + key)
    if (!enabled) return
    // What is written so far goes first: the shell completes it, or drops it.
    send(draft + encodeKey(key, ctrl))
    setDraft('')
    setCtrl(false)
  }

  return (
    <>
      <View className="flex-row items-center gap-2 px-4 pb-2">
        <T className="font-mono text-[16px] text-accent-primary">$</T>
        <TextInput
          value={draft}
          onChangeText={(next) => {
            // With ctrl held, the next letter goes straight to the shell.
            if (ctrl && next.length === draft.length + 1) press(next.slice(-1))
            else setDraft(next)
          }}
          onSubmitEditing={({ nativeEvent }) => run(nativeEvent.text)}
          submitBehavior="submit"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          spellCheck={false}
          smartInsertDelete={false}
          keyboardAppearance="dark"
          returnKeyType="go"
          accessibilityLabel={words.command}
          className="min-h-11 flex-1 font-mono text-[16px] text-primary"
        />
        <Press
          disabled={!enabled}
          onPress={() => run(draft)}
          className="min-h-11 justify-center rounded-[12px] bg-action-primary px-4 disabled:opacity-40"
        >
          <T className="text-[15px] font-semibold text-inverse">{words.run}</T>
        </Press>
      </View>
      <View>
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="always"
          showsHorizontalScrollIndicator={false}
          contentContainerClassName="gap-2 px-4 pb-2"
        >
          {recent.map((command) => (
            <Press
              key={command}
              disabled={!enabled}
              onPress={() => run(command)}
              className="min-h-11 max-w-[260px] justify-center rounded-full bg-surface-sunken px-4 disabled:opacity-40"
            >
              <T numberOfLines={1} className="font-mono text-[14px]">
                {command}
              </T>
            </Press>
          ))}
        </ScrollView>
      </View>
      <KeyRow ctrl={ctrl} onKey={press} />
    </>
  )
}
