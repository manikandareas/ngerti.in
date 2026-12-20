import { useState } from 'react'

import { journeys, navigate, reset } from '../journeys'

import { Accounts } from './Accounts'
import { Chat } from './Chat'
import { Computer } from './Computer'
import { FlowContext, Night, initialData, useFlow } from './flow'
import { GettingStarted } from './GettingStarted'
import { Login, Provider } from './Login'
import { Move } from './Move'
import { Result } from './Pages'
import { Recovery } from './Recovery'
import { Team } from './Team'

import type { Flow } from './flow'
import type { Route } from '../journeys'

const screens: Record<string, React.ComponentType> = {
  accounts: Accounts,
  name: Accounts,
  registered: Accounts,
  rented: Accounts,
  codex: Login,
  expired: Login,
  second: Login,
  reconnect: Login,
  provider: Provider,
  authorize: Provider,
  computer: Computer,
  onboarding: Computer,
  local: Computer,
  join: Computer,
  waiting: Computer,
  rent: Computer,
  homeCloud: Computer,
  homeCheck: Computer,
  setup: Computer,
  picker: Move,
  review: Move,
  project: Move,
  failure: Move,
  fallback: Move,
  saved: Move,
  shared: Move,
  addKey: Team,
  shareKey: Team,
  shareComputer: Team,
  pair: Team,
  import: Team,
  bundle: Team,
  started: Chat,
  ready: Chat,
  draft: Chat,
  menu: Chat,
  model: Chat,
  teamKey: Chat,
  paired: Chat,
  moved: Chat,
  bound: Recovery,
  activeChat: Recovery,
  lostAccess: Recovery,
  pausedChat: Recovery,
  restored: Recovery,
  workspace: GettingStarted,
  firstEmpty: GettingStarted,
  first: GettingStarted,
  intro: GettingStarted,
  home: GettingStarted,
  homeReady: GettingStarted,
  pendingBot: GettingStarted,
  restoredBot: GettingStarted,
  welcome: GettingStarted,
  bot: GettingStarted,
  resumeBot: GettingStarted,
}

function Screen() {
  const { screen } = useFlow()
  const View = screens[screen]

  return <View />
}

export function Redesign({ route, dark }: { route: Route; dark: boolean }) {
  const { journey, current, state, index } = route
  const [data, setData] = useState(() => initialData(journey.id))
  const [outcome, setOutcome] = useState<{
    index: number
    state: string
    title: string
    detail: string
  }>()
  const restart = () => {
    navigate(journey.id, 0)
    reset()
  }
  const flow: Flow = {
    route,
    id: journey.id,
    screen: current.screen,
    state,
    data,
    patch: (changes) => setData((before) => ({ ...before, ...changes })),
    go: (screen, variant, id = journey.id) => {
      const target = journeys.find((j) => j.id === id)
      const at = target?.steps.findIndex((step) => step.screen === screen)

      if (at === undefined || at < 0) throw new Error(`Unknown prototype route ${id}/${screen}`)
      navigate(id, at, variant)
    },
    next: () => {
      if (['homeCheck', 'waiting'].includes(current.screen))
        setData((before) => ({ ...before, checking: false }))
      if (index + 1 < journey.steps.length) navigate(journey.id, index + 1)
      else restart()
    },
    back: () => {
      if (outcome) setOutcome(undefined)
      else navigate(journey.id, Math.max(0, index - 1))
    },
    restart,
    finish: (title, detail) => setOutcome({ index, state, title, detail }),
  }

  if (outcome && (index !== outcome.index || state !== outcome.state)) setOutcome(undefined)

  return (
    <Night.Provider value={dark}>
      <FlowContext.Provider value={flow}>
        <div
          key={`${String(index)}-${state}`}
          className="@container flex w-full min-w-0 flex-col bg-surface-sheet has-[[data-surface=dialog]]:bg-surface-sunken/60"
          data-preview={current.screen}
        >
          <div className="flex flex-1 flex-col items-center justify-center p-4 @[460px]:p-6">
            {outcome ? (
              <Result
                title={outcome.title}
                detail={outcome.detail}
                back={() => setOutcome(undefined)}
              />
            ) : (
              <Screen />
            )}
          </div>
        </div>
      </FlowContext.Provider>
    </Night.Provider>
  )
}
