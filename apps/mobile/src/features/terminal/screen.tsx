// A shell on the computer, with the keys a phone keyboard lacks.
import { useRouter } from 'expo-router'
import { Folder, GitBranch, Power } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'
import { useCSSVariable } from 'uniwind'

import { useConversations, useSession } from '../../api/hooks'
import { copy } from '../../copy'
import { NavBar } from '../../kit/bars'
import { BigButton, IconButton } from '../../kit/buttons'
import { T } from '../../kit/text'
import { expectedWorkspace } from '../code/groups'
import { taskMemory } from '../code/task-memory'

import { CommandBar } from './command-bar'
import { connectTerminal } from './connect'
import { encodeKey } from './keys'
import TerminalEmulator from './view.dom'

import type { TerminalState } from './connect'
import type { TerminalView } from './view.dom'

const FRAME_MS = 16
// Keep reattachment in memory only.
const shells = taskMemory<string>()

export function TerminalScreen({ id }: { id: string }) {
  const router = useRouter()
  const session = useSession()
  const task = useConversations().data?.find(({ sessionId }) => sessionId === id)
  const view = useRef<TerminalView>(null)
  const shell = useRef<ReturnType<typeof connectTerminal>>(null)
  const size = useRef<[number, number]>([80, 24])
  const [drawn, setDrawn] = useState(false)
  const [round, setRound] = useState(0)
  const [state, setState] = useState<TerminalState>({ state: 'connecting' })
  const [ctrl, setCtrl] = useState(false)
  // The emulator has the keyboard: a program such as vim is being typed into.
  const [raw, setRaw] = useState(false)
  const leaving = useRef(false)
  const words = copy().terminal
  const [background, foreground, cursor, selectionBackground] = useCSSVariable([
    '--color-surface-canvas',
    '--color-primary',
    '--color-link',
    '--color-state-selected',
  ]) as string[]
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
        terminalId: shells.get(session.server, id),
      },
      {
        state: (next) => {
          if (next.state === 'open') shells.set(session.server, id, connection.terminalId())
          if (next.state === 'ended') shells.delete(session.server, id)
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

  const ended = state.state === 'ended' ? state : undefined

  return (
    <KeyboardAvoidingView behavior="padding" className="flex-1 bg-surface-canvas">
      <NavBar
        title={words.title}
        note={state.state === 'open' ? state.label || task?.title : words.connecting}
        right={
          <View className="flex-row items-center rounded-full border border-line-control bg-surface-raised">
            <IconButton
              icon={GitBranch}
              label={copy().code.changes}
              onPress={() => router.navigate(`/review/${id}`)}
            />
            <IconButton
              icon={Folder}
              label={copy().mobile.files}
              onPress={() => router.navigate(`/project/${id}`)}
            />
            {state.state === 'open' && (
              <IconButton
                icon={Power}
                label={words.end}
                onPress={() => {
                  leaving.current = true
                  shell.current?.terminate()
                }}
              />
            )}
          </View>
        }
      />
      <View className="mx-1 my-3 flex-1 overflow-hidden">
        <TerminalEmulator
          ref={view}
          theme={{ background, foreground, cursor, selectionBackground }}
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
            // Use the installed WebView bridge, which queues the first update until mounted.
            useExpoDOMWebView: false,
            scrollEnabled: false,
            hideKeyboardAccessoryView: true,
            contentInsetAdjustmentBehavior: 'never',
            style: { flex: 1, backgroundColor: background },
          }}
        />
      </View>
      {ended && (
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
      )}
      <CommandBar
        id={id}
        server={session?.server}
        ctrl={ctrl}
        setCtrl={setCtrl}
        hidden={Boolean(ended)}
        enabled={state.state === 'open'}
        raw={raw}
        send={send}
      />
    </KeyboardAvoidingView>
  )
}
