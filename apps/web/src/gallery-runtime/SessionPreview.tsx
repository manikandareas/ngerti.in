import { useState } from 'react'

import { AgentAvatar } from '../components/agent/AgentAvatar'
import { Composer } from '../components/agent/panel/Composer'
import { useSessionRuntimeControl } from '../components/agent/panel/conversationRuntimeControl'
import { ChiefIntroduction } from '../components/channels/ChiefIntroduction'
import { toast } from '../components/ui/toast'
import { HomeView } from '../views/home/HomeView'
import { AgentSetupFlow } from '../views/onboarding/setup/AgentSetupFlow'

import { chatState, firstSettings, keyHost } from './firstChatSamples'
import { openStep } from './journeys'
import { OpeningChat } from './OpeningChat'
import { claude, codex, runtime, teamId, teamKey, user } from './samples'
import { noop } from './transport'

import type { Sample } from './fixtures'
import type { Route } from './journeys'
import type { FirstBotSetup } from '../api/proactive'
import type { RuntimeInstance } from '../types/runtime'

function hostFor({ current: { screen }, state }: Route) {
  if (state === 'codexChat') return codex
  if (state === 'claudeChat') return claude
  if (state === 'openCodeChat') return runtime('opencode')
  if (state === 'piChat') return runtime('pi')
  if (screen === 'pausedChat') return keyHost('pausedOwner')

  return keyHost(state, `${screen}-${state}`)
}

const seed = { text: 'Review the launch checklist before Friday.', nonce: 1 }

function simulateSend() {
  toast.success('Simulasi selesai. Pesan tidak dikirim.')

  return false
}

export function SessionPreview({ route, bot }: { route: Route; bot?: FirstBotSetup }) {
  const { state, journey } = route
  const message = journey.id === 'grant' || journey.id === 'resume'
  const host = hostFor(route)

  return (
    <ChatPreview
      host={host}
      bot={bot}
      draft={message}
      admin={state === 'admin'}
      connection={host.provider === 'pi' && state !== 'piChat' ? teamKey.connectionId : undefined}
    />
  )
}

export function ChatPreview({
  host,
  bot,
  draft = false,
  admin = false,
  connection,
}: {
  host: RuntimeInstance
  bot?: FirstBotSetup
  draft?: boolean
  admin?: boolean
  connection?: string
}) {
  const [menu, setMenu] = useState(false)
  const control = useSessionRuntimeControl({
    teamId,
    currentUser: user,
    isTeamAdmin: admin,
    activeTab: {
      id: 'current',
      sessionId: draft ? 'draft' : 'dm',
      runtimeId: host.id,
      agentRuntime: host.provider,
      streaming: false,
      providerConnectionId: connection,
    },
    runtimeInstances: [host],
    runtimeInstancesLoading: false,
    runtimeInstancesError: null,
    runtimeQuotas: new Map(),
    update: noop,
    refreshHistory: () => Promise.resolve(),
  })

  return (
    <>
      {!draft && (
        <>
          <BotLabel bot={bot} />
          <OpeningChat name={bot?.name ?? 'Mochi'} avatar={bot?.avatar ?? '07-ada'} />
        </>
      )}
      <Composer
        runtimeControl={control}
        agentMenu={[menu, setMenu]}
        onSend={simulateSend}
        onStop={noop}
        pendingSeed={draft ? seed : undefined}
      />
    </>
  )
}

function BotLabel({ bot }: { bot?: FirstBotSetup }) {
  return (
    <div className="flex items-center gap-2 font-medium">
      <AgentAvatar agentId="bot" avatar={bot?.avatar ?? '07-ada'} /> {bot?.name ?? 'Mochi'}
    </div>
  )
}

export function FirstChat({ sample }: { sample: Sample }) {
  const { route, selectedChat } = sample
  const {
    journey,
    current: { screen },
    state,
  } = route

  if (screen === 'started' || (screen === 'intro' && state.endsWith('Chat')))
    return <SessionPreview route={route} bot={sample.getBot()} />
  if (screen === 'intro')
    return (
      <>
        <BotLabel bot={sample.getBot()} />
        <ChiefIntroduction
          teamId={teamId}
          settings={firstSettings(route)}
          onStarted={() => openStep(journey, 'intro', selectedChat())}
        />
      </>
    )

  if (['workspace', 'first'].includes(journey.id)) {
    return (
      <AgentSetupFlow
        teamId={teamId}
        createFirstBot
        workspaceCreated
        onFinish={(id, bot, connection) => {
          sample.rememberBot(bot)
          openStep(journey, 'intro', chatState(id, connection))
        }}
      />
    )
  }

  return (
    <HomeView
      teamId={teamId}
      onOpenLink={() => false}
      onOpenConversation={() => openStep(journey, 'started', selectedChat())}
    />
  )
}
