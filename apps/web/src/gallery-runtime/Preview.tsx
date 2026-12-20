import { useState } from 'react'

import { BotImportDialog } from '../components/channels/BotImportDialog'
import { ChiefSelectionDialog } from '../components/sidebar/ChiefSelectionDialog'
import { Button } from '../components/ui/button'
import { AgentSetupFlow } from '../views/onboarding/setup/AgentSetupFlow'
import { AgentSetupHost } from '../views/onboarding/setup/AgentSetupHost'
import { AddAgentDialog } from '../views/settings/AddAgentDialog'
import { AddProviderDialog } from '../views/settings/AddProviderDialog'
import { AgentList } from '../views/settings/AgentList'
import { BoxAccessDialog } from '../views/settings/BoxAccessDialog'
import { BoxAgentSetup } from '../views/settings/BoxAgentSetup'
import { BoxRow } from '../views/settings/BoxRow'
import { ConnectAgentDialog } from '../views/settings/ConnectAgentDialog'
import { JoinDialog } from '../views/settings/JoinDialog'
import { LocalAgentShareDialog } from '../views/settings/LocalAgentShareDialog'
import { EditProviderDialog, ProviderShareDialog } from '../views/settings/ProviderDialogs'
import { RuntimeLoginDialog } from '../views/settings/RuntimeLoginDialog'

import { Conversation, Move } from './Conversation'
import { navigate } from './journeys'
import { NewBot } from './NewBot'
import { claude, cloud, mac, runtime, teamId, teamKey } from './samples'
import { FirstChat, SessionPreview } from './SessionPreview'
import { join } from './transport'
import { useEntryActions } from './useEntryActions'

import type { Sample } from './fixtures'
import type { RuntimeInstance } from '../types/runtime'

const teamMac = { ...mac, privateComputer: false, label: 'Studio Mac · Team' }

type Actions = { sample: Sample; close: () => void; next: () => void }
function teamDialog({ sample, close, next }: Actions) {
  const {
    current: { screen },
    state,
  } = sample.route

  switch (screen) {
    case 'pair':
      return (
        <ConnectAgentDialog
          link={{ url: 'wss://studio.example/acp', code: 'demo', expiresAt: sample.expiresAt }}
          teams={[
            {
              id: teamId,
              name: 'Studio',
              role: state === 'restricted' ? 'EDITOR' : 'ADMINISTRATOR',
            },
            { id: 'design', name: 'Design', role: 'EDITOR' },
          ]}
          currentTeamId={teamId}
          onClose={close}
          onConnected={next}
        />
      )
    case 'shareComputer':
      if (['privateCloud', 'privateMac', 'managed'].includes(state)) {
        const device =
          state === 'privateMac' ? mac : { ...cloud, privateComputer: state !== 'managed' }

        return (
          <div className="my-auto">
            <BoxRow
              teamId={teamId}
              device={device}
              thisComputer={false}
              agents={[runtime('codex', device)]}
              onChanged={next}
              onSelect={() => navigate('connect', 0)}
            />
          </div>
        )
      }
      if (state === 'mac')
        return (
          <LocalAgentShareDialog teamId={teamId} device={teamMac} onClose={close} onSaved={next} />
        )

      return (
        <BoxAccessDialog
          teamId={teamId}
          device={{
            ...cloud,
            label: 'Studio Linux',
            privateComputer: false,
            box: { provider: 'instabox', state: 'running' },
          }}
          onClose={close}
          onSaved={next}
        />
      )
    case 'addKey':
      if (state === 'edit')
        return (
          <EditProviderDialog teamId={teamId} connection={teamKey} onClose={close} onSaved={next} />
        )

      return <AddProviderDialog teamId={teamId} onClose={close} onSaved={next} />
    case 'shareKey':
      return (
        <ProviderShareDialog teamId={teamId} connection={teamKey} onClose={close} onSaved={next} />
      )

    default:
      return <Conversation sample={sample} />
  }
}

function botDialog(actions: Actions) {
  const { sample, close } = actions
  const {
    current: { screen },
    state,
  } = sample.route

  switch (screen) {
    case 'bot':
      if (state === 'chief') return <ChiefSelectionDialog teamId={teamId} onClose={close} />

      return <NewBot sample={sample} close={close} />
    case 'resumeBot':
    case 'setup':
      return <NewBot sample={sample} close={close} />
    case 'onboarding':
    case 'welcome':
      return (
        <AgentSetupFlow
          teamId={teamId}
          initialDone={screen === 'welcome'}
          onFinish={close}
          onStep={(step) => navigate('onboarding', step === 'complete' ? 4 : 0)}
        />
      )
    case 'import':
    case 'bundle':
      return <BotImportDialog teamId={teamId} onClose={close} onOpen={close} />

    default:
      return teamDialog(actions)
  }
}

function accountDialog(
  actions: Actions & { done: (item: RuntimeInstance) => void; added: (id: string) => void },
) {
  const { sample, close, next, done, added } = actions
  const {
    journey,
    current: { screen },
    state,
  } = sample.route

  if (
    ['accounts', 'computer', 'waiting', 'rent', 'rented', 'local', 'registered'].includes(screen)
  ) {
    if (state === 'list')
      return (
        <AgentList
          teamId={teamId}
          loading={false}
          instances={sample.instances()}
          quotas={new Map()}
          selectedId={null}
          filter=""
          onSelect={() => navigate('desktop', 3)}
        />
      )

    return (
      <AddAgentDialog
        teamId={teamId}
        onAdded={added}
        onClose={close}
        firstChatAccounts={journey.id === 'onboarding' ? [] : undefined}
      />
    )
  }
  switch (screen) {
    case 'join':
      return <JoinDialog join={join} onClose={next} />
    case 'name':
    case 'second':
    case 'provider':
    case 'authorize':
      return (
        <BoxAgentSetup
          teamId={teamId}
          device={cloud}
          agents={[claude]}
          provider={journey.id === 'another' ? 'claude-code' : 'opencode'}
          quick={journey.id === 'provider'}
          onDone={(id) => (id ? added(id) : close())}
        />
      )
    case 'expired':
    case 'reconnect':
    case 'codex': {
      const instance = runtime(
        screen === 'codex' ? 'codex' : 'claude-code',
        journey.id === 'desktop' ? mac : cloud,
      )

      return (
        <RuntimeLoginDialog
          teamId={teamId}
          instance={instance}
          apiKey={state === 'manage'}
          onClose={(ok) => {
            if (!ok) close()
            else done(instance)
          }}
        />
      )
    }

    default:
      return botDialog(actions)
  }
}

const reopen = () => parent.dispatchEvent(new Event('runtime-reset'))

export function Preview({ sample }: { sample: Sample }) {
  const {
    route: {
      journey,
      current: { screen },
      index,
    },
    follow,
  } = sample
  const [closed, setClosed] = useState(false)
  const [connected, setConnected] = useState<RuntimeInstance>()

  useEntryActions(sample)
  const next = () => {
    navigate(journey.id, index + 1)
  }
  const close = () => setClosed(true)
  const done = (item: RuntimeInstance) => {
    if (journey.id === 'bot') return navigate('bot', 5)
    if (journey.id === 'onboarding') return navigate('onboarding', 4)
    follow('ready')
    setConnected(item)
  }
  const added = (id: string) => {
    const found = sample.instances().find((item) => item.id === id)

    if (found) done(found)
    else close()
  }

  function show() {
    if (
      ['home', 'personal', 'pending', 'workspace', 'first'].includes(journey.id) ||
      screen === 'intro'
    )
      return <FirstChat sample={sample} />
    if (['grant', 'resume'].includes(journey.id)) return <SessionPreview route={sample.route} />
    if (connected) return <Conversation sample={sample} connected={connected} />
    if (closed)
      return (
        <div className="m-auto">
          <Button variant="secondary" onClick={reopen}>
            Buka kembali
          </Button>
        </div>
      )
    if (['move', 'project', 'fallback'].includes(journey.id) || screen === 'shared')
      return <Move sample={sample} />

    return accountDialog({ sample, close, next, done, added })
  }

  return (
    <div className="flex h-dvh flex-col overflow-y-auto bg-surface-sheet text-main">
      <AgentSetupHost />
      <div className="mx-auto flex w-full max-w-[760px] flex-1 flex-col justify-end gap-5 px-5 pb-[8vh] has-[[data-new-task]]:justify-center has-[[data-new-task]]:py-4">
        {show()}
      </div>
    </div>
  )
}
