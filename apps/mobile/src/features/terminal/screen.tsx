// A shell on the computer, with the keys a phone keyboard lacks.
import { useRouter } from 'expo-router'
import { Power } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { LogBox, ScrollView, TextInput, View } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { ScopedTheme } from 'uniwind'

import { useConversations, useSession } from '../../api/hooks'
import { copy } from '../../copy'
import { NavBar } from '../../kit/bars'
import { BigButton, IconButton } from '../../kit/buttons'
import { LightStatusBar } from '../../kit/light-status-bar'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'
import { expectedWorkspace } from '../code/groups'

import { connectTerminal } from './connect'
import { KeyRow } from './key-row'
import { encodeKey } from './keys'
import TerminalEmulator from './view.dom'

import type { TerminalState } from './connect'
import type { TerminalView } from './view.dom'
import type { TextInputInstance } from 'react-native'

// Expo sends the props a second time before its web view is there. It has them from the start.
LogBox.ignoreLogs([/Unable to find the 'DomWebView' view/])

const FIRST = ['git status', 'ls']
const MOST = 6
const FRAME_MS = 16
// What a person left running and typed, while the app runs. Commands can hold secrets, so they
// are never stored.
const shells = new Map<string, string>()
const typed = new Map<string, string[]>()

export function TerminalScreen({ id }: { id: string }) {
  const router = useRouter()
  const session = useSession()
  const task = useConversations().data?.find(({ sessionId }) => sessionId === id)
  const view = useRef<TerminalView>(null)
  const input = useRef<TextInputInstance>(null)
  const shell = useRef<ReturnType<typeof connectTerminal>>(null)
  const size = useRef<[number, number]>([80, 24])
  const [drawn, setDrawn] = useState(false)
  const [round, setRound] = useState(0)
  const [state, setState] = useState<TerminalState>({ state: 'connecting' })
  const [draft, setDraft] = useState('')
  const [ctrl, setCtrl] = useState(false)
  // The emulator has the keyboard: a program such as vim is being typed into.
  const [raw, setRaw] = useState(false)
  const [recent, setRecent] = useState(() => typed.get(id) ?? FIRST)
  const leaving = useRef(false)
  const words = copy().terminal
  const workspace = task && expectedWorkspace(task)
  const known = Boolean(workspace)
  const latest = useRef(workspace)

  useEffect(() => {
    latest.current = workspace
  })
  useEffect(() => {
    if (!drawn || !known || !session) return
    let waiting: string[] = []
    let timer: ReturnType<typeof setTimeout> | undefined
    const [cols, rows] = size.current
    const connection = connectTerminal(
      {
        server: session.server,
        sessionId: id,
        expectedWorkspace: latest.current,
        cols,
        rows,
        terminalId: shells.get(id),
      },
      {
        state: (next) => {
          if (next.state === 'open') shells.set(id, connection.terminalId())
          if (next.state === 'ended') shells.delete(id)
          if (next.state === 'ended' && leaving.current) router.back()
          else setState(next)
        },
        // Many small pieces make one call into the web view.
        output: (base64) => {
          waiting.push(base64)
          timer ??= setTimeout(() => {
            view.current?.write(...waiting)
            waiting = []
            timer = undefined
          }, FRAME_MS)
        },
        gap: () => view.current?.reset(),
      },
    )

    shell.current = connection

    return () => {
      clearTimeout(timer)
      shell.current = null
      connection.close()
    }
  }, [drawn, known, session, id, round, router])

  function send(text: string) {
    shell.current?.input(text)
  }

  function run(command: string) {
    send(`${command}\r`)
    setDraft('')
    if (!command.trim()) return
    const next = [command, ...recent.filter((one) => one !== command)].slice(0, MOST)

    typed.set(id, next)
    setRecent(next)
  }

  function press(key: string) {
    if (key === 'ctrl') return setCtrl(!ctrl)
    if (/^[/|~-]$/.test(key) && !ctrl && !raw) return setDraft(draft + key)
    // What is written so far goes first: the shell completes it, or drops it.
    send(draft + encodeKey(key, ctrl))
    setDraft('')
    setCtrl(false)
  }

  const ended = state.state === 'ended' ? state : undefined

  return (
    <ScopedTheme theme="stage">
      <LightStatusBar />
      <KeyboardAvoidingView behavior="padding" className="flex-1 bg-[#0f0e14]">
        <NavBar
          title={words.title}
          note={state.state === 'open' ? state.label || task?.title : words.connecting}
          className="bg-[#0f0e14]"
          right={
            state.state === 'open' && (
              <IconButton
                icon={Power}
                label={words.end}
                onPress={() => {
                  leaving.current = true
                  shell.current?.terminate()
                }}
              />
            )
          }
        />
        <View className="flex-1">
          <TerminalEmulator
            ref={view}
            onSize={async (cols, rows) => {
              size.current = [cols, rows]
              shell.current?.resize(cols, rows)
              setDrawn(true)
            }}
            onKeys={async (data) => {
              send(ctrl ? encodeKey(data, true) : data)
              setCtrl(false)
            }}
            onFocus={async (focused) => setRaw(focused)}
            dom={{
              scrollEnabled: false,
              hideKeyboardAccessoryView: true,
              contentInsetAdjustmentBehavior: 'never',
              style: { flex: 1, backgroundColor: '#0f0e14' },
            }}
          />
        </View>
        {ended ? (
          <View className="gap-4 px-5 pb-8 pt-3">
            <T accessibilityLiveRegion="polite" className="leading-relaxed text-secondary">
              {ended.reason === 'exit' ? words.exit(ended.code ?? 0) : words.ended[ended.reason]}
            </T>
            {ended.reason !== 'denied' && (
              <BigButton
                onPress={() => {
                  view.current?.reset()
                  setRound(round + 1)
                }}
              >
                {words.again}
              </BigButton>
            )}
          </View>
        ) : (
          <>
            <View className="flex-row items-center gap-2 px-4 pb-2">
              <T className="font-mono text-[16px] text-accent-primary">$</T>
              <TextInput
                ref={input}
                value={draft}
                onChangeText={(next) => {
                  // With ctrl held, the next letter goes straight to the shell.
                  if (ctrl && next.length === draft.length + 1) press(next.slice(-1))
                  else setDraft(next)
                }}
                onSubmitEditing={() => run(draft)}
                submitBehavior="submit"
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="off"
                spellCheck={false}
                smartInsertDelete={false}
                keyboardAppearance="dark"
                returnKeyType="go"
                accessibilityLabel={words.command}
                className="min-h-11 flex-1 font-mono text-[16px] text-white"
              />
              <Press
                disabled={state.state !== 'open'}
                onPress={() => run(draft)}
                className="min-h-11 justify-center rounded-[12px] bg-accent-primary px-4 disabled:opacity-40"
              >
                <T className="text-[15px] font-semibold text-onattention">{words.run}</T>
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
                    disabled={state.state !== 'open'}
                    onPress={() => run(command)}
                    className="min-h-11 max-w-[260px] justify-center rounded-full bg-white/10 px-4 disabled:opacity-40"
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
        )}
      </KeyboardAvoidingView>
    </ScopedTheme>
  )
}
