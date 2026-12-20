import { useEffect, useRef, useState } from 'react'

import { AgentSetupRequiredCard } from '../components/agent/panel/AgentSetupRequiredCard'
import { Composer } from '../components/agent/panel/Composer'
import { useSessionRuntimeControl } from '../components/agent/panel/conversationRuntimeControl'
import { FailureRow } from '../components/agent/panel/FailureRow'
import { FallbackSetupDialog } from '../components/agent/panel/FallbackSetupDialog'
import { ModelSelector } from '../components/agent/panel/ModelSelector'
import { useAddAgent } from '../components/agent/panel/useAddAgent'
import { useRuntimeModelConfig } from '../components/agent/panel/useRuntimeModelConfig'
import { toast } from '../components/ui/toast'
import { RUNTIME_INSTANCES_CHANGED } from '../hooks/useRuntimeInstances'
import { t } from '../i18n'
import { accountRevision, chatAccounts } from '../lib/providerPresentation'
import { firstChatIssue } from '../views/onboarding/setup/firstChatIssue'
import { RuntimeFallbackPicker } from '../views/settings/RuntimeFallbackPicker'
import { useRuntimeFallback } from '../views/settings/useRuntimeFallback'

import { chatState, keyHost } from './firstChatSamples'
import { claude, cloud, codex, external, mac, pi, runtime, teamId, user } from './samples'
import { noop } from './transport'

import type { Sample } from './fixtures'
import type { SessionConfigPick } from '../api/session-config-types'
import type { RuntimeTab } from '../components/agent/panel/sessionRuntimeContext'
import type { RuntimeInstance } from '../types/runtime'

const draft = { text: 'Summarize the release notes for the team.', nonce: 1 }

function send() {
  toast.success('Simulasi selesai. Pesan tidak dikirim.')

  return false
}

function initialAccount(journey: string, state: string) {
  if (state === 'claudeChat') return claude
  if (journey === 'team' || state === 'teamChat') return chatAccounts([pi], 'workspace')[0]

  switch (journey) {
    case 'another':
      return runtime('claude-code', cloud, true, 'Claude Code 2')
    case 'provider':
      return runtime('opencode')
    case 'repair':
      return claude
    case 'desktop':
      return runtime('codex', mac)
    case 'pair':
      return external
    default:
      return codex
  }
}

function modelSource(account?: RuntimeInstance) {
  return {
    modelRuntime: account?.apiKeyOf?.runtimeId ?? account?.id,
    connectionId: account?.apiKeyOf?.connectionId,
  }
}

function selection(
  { current: { screen }, state, journey }: Sample['route'],
  bound: boolean,
  added?: RuntimeInstance,
  chosen?: string,
) {
  const existing =
    state === 'offline'
      ? runtime('claude-code', { ...mac, online: false })
      : runtime('claude-code', cloud, false)
  const selected = added ?? initialAccount(journey.id, state)
  const accounts = chatAccounts([claude, codex, pi], 'workspace')

  if (!accounts.some(({ id }) => id === selected.id)) accounts.push(selected)
  const setupIssue = firstChatIssue([keyHost(state)], undefined, 'workspace')
  const options = !chosen && (setupIssue || ['empty', 'error'].includes(state)) ? [] : accounts
  let active: RuntimeInstance | undefined = selected

  if (chosen) active = options.find(({ id }) => id === chosen)
  else if (bound) active = existing
  else if (['draft', 'menu'].includes(screen)) active = undefined
  const unavailable = bound && state === 'revoked'
  const current = unavailable
    ? { ...pi, keyState: 'unavailable' as const, label: 'Research' }
    : (active ?? null)

  return { active, options: bound ? [existing] : options, current, unavailable, setupIssue }
}

export function Conversation({
  sample,
  connected,
}: {
  sample: Sample
  connected?: RuntimeInstance
}) {
  const {
    route: {
      current: { screen },
      state,
    },
    follow,
  } = sample
  const [open, setOpen] = useState(screen === 'menu')
  const [pick, setPick] = useState<SessionConfigPick>({})
  const [resolved, setResolved] = useState(false)
  const bound = screen === 'bound' && !resolved
  const [added, setAdded] = useState(connected)
  const [chosen, select] = useState<string>()
  const { active, options, current, unavailable, setupIssue } = selection(
    sample.route,
    bound,
    added,
    chosen,
  )
  const choose = (id: string) => {
    select(id)
    setPick({})
    follow('model', chatState(id, options.find((item) => item.id === id)?.apiKeyOf?.connectionId))
  }
  const add = useAddAgent(
    teamId,
    (id) => {
      setAdded(sample.instances().find((item) => item.id === id))
      choose(id)
    },
    options,
  )
  const { modelRuntime, connectionId } = modelSource(active)
  const model = useRuntimeModelConfig(
    teamId,
    modelRuntime,
    pick,
    setPick,
    connectionId,
    true,
    accountRevision(active),
  )
  const [showModel, setShowModel] = useState(screen === 'model')

  useEffect(() => {
    if (!bound) return
    const done = () => {
      setResolved(true)
      follow('ready')
    }

    window.addEventListener(RUNTIME_INSTANCES_CHANGED, done)

    return () => window.removeEventListener(RUNTIME_INSTANCES_CHANGED, done)
  }, [bound, follow])

  return (
    <>
      {add.dialog}
      {bound && state === 'card' && (
        <AgentSetupRequiredCard
          teamId={teamId}
          runtimeId={claude.id}
          message="Sign in to continue."
          retryText={draft.text}
        />
      )}
      <Composer
        variant="hero"
        newChat={!bound}
        taskHome={bound ? undefined : { title: t('What should we work on today?') }}
        pendingSeed={sample.route.journey.id === 'draft' ? undefined : draft}
        agentMenu={[
          open,
          (value) => {
            setOpen(value)
            if (value) follow('menu')
          },
        ]}
        onSend={send}
        onStop={noop}
        runtimeControl={{
          teamId,
          value: current,
          options,
          unavailable,
          ...(!options.length &&
            state !== 'error' && { onConnectAgent: add.control.onAddAgent, setupIssue }),
          ...(state === 'pinned' && { lockedComputer: { label: cloud.label } }),
          ...(state === 'error' && { error: 'Could not load runtimes. Try again.' }),
          ...(!bound && { onSelect: choose, ...add.control }),
        }}
        newConversationModelControl={
          active &&
          !bound && (
            <ModelSelector
              hero
              disabled={false}
              control={{
                ...model,
                open: showModel || model.open,
                setOpen: (value) => {
                  setShowModel(false)
                  model.setOpen(value)
                },
              }}
            />
          )
        }
      />
    </>
  )
}

export function Move({ sample }: { sample: Sample }) {
  const {
    route: {
      current: { screen },
      state,
      journey,
    },
    follow,
    move: { target },
  } = sample
  const [menu, setMenu] = useState(screen === 'picker')
  const [fallback, setFallback] = useState(screen === 'fallback')
  const [tab, update] = useState<RuntimeTab>({
    id: 'example',
    sessionId: 'example-task',
    streaming: false,
    runtimeId: screen === 'moved' ? target.id : claude.id,
    agentRuntime: screen === 'moved' ? target.provider : claude.provider,
  })
  const control = useSessionRuntimeControl({
    teamId,
    isTeamAdmin: true,
    currentUser: user,
    activeTab: tab,
    runtimeInstances: [claude, target],
    runtimeInstancesLoading: false,
    runtimeInstancesError: null,
    runtimeQuotas: new Map(),
    update: (patch) => update((prev) => ({ ...prev, ...patch })),
    refreshHistory: () => Promise.resolve(),
  })
  const { save } = useRuntimeFallback(teamId, claude.id, journey.id === 'fallback')
  const initialized = useRef(false)

  useEffect(() => {
    if (initialized.current || !['review', 'project', 'shared'].includes(screen)) return
    initialized.current = true
    control?.onSelect?.(target.id, sample.move.device.access)
  }, [screen, control, target, sample])
  const moved = tab.runtimeId === target.id

  useEffect(() => {
    if (moved) follow(journey.id === 'fallback' ? 'saved' : 'moved')
    else if (control?.confirm) follow('review')
    else if (control?.projectMove) follow('project')
    else if (fallback) follow('fallback')
    else if (menu) follow('picker')
  }, [control?.confirm, control?.projectMove, moved, fallback, menu, journey, follow])

  if (!control) return null
  if (screen === 'saved' || (moved && journey.id === 'fallback'))
    return <RuntimeFallbackPicker teamId={teamId} instance={claude} canEdit />

  return (
    <>
      {screen === 'failure' && (
        <FailureRow onSwitchAgent={() => setMenu(true)} onSetUpFallback={() => setFallback(true)}>
          Claude Code could not run this turn.
        </FailureRow>
      )}
      <Composer
        runtimeControl={control}
        onSend={send}
        onStop={noop}
        pendingSeed={draft}
        agentMenu={[menu, setMenu]}
      />
      {fallback && (
        <FallbackSetupDialog
          open
          runtime={claude}
          candidates={state === 'empty' ? [] : [target]}
          control={control}
          onClose={() => setFallback(false)}
          onSave={async (id) => {
            await save(id)
            setFallback(false)
            control.onSelect?.(id)

            return true
          }}
        />
      )}
    </>
  )
}
