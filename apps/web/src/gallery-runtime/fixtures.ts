import { createComputers } from './computers'
import { chatState, firstSettings } from './firstChatSamples'
import { link } from './journeys'
import { claude, codex, modelConfig, moveSample } from './samples'
import { noop, mockTransport, previewLogin, workspaceMethods } from './transport'

import type { Route } from './journeys'
import type { FirstBotSetup } from '../api/proactive'
import type { SessionConfigPick } from '../api/session-config-types'
import type { AgentProvider, RuntimeLoginStatus } from '../types/runtime'

function loginStep(provider: AgentProvider, { journey, current }: Route) {
  if (provider === 'codex') return 'codex'
  if (provider === 'claude-code') return journey.id === 'another' ? 'second' : 'reconnect'

  return current.screen === 'authorize' ? 'authorize' : 'provider'
}

// Each jump starts an independent example. Following a live interaction only moves the
// guide, so a form, its draft and the open dialog stay mounted.
export function install(route: Route, profile?: FirstBotSetup) {
  let bot = profile
  const {
    journey,
    current: { screen },
    state,
  } = route
  const move = moveSample(route)
  let live = true
  let active = route.index

  function follow(next: string, resetState: boolean | string = false) {
    const at = journey.steps.findIndex((step) => step.screen === next)

    if (!live || at < 0 || (at === active && !resetState)) return
    active = at
    parent.history.replaceState(
      null,
      '',
      link(journey.id, at, typeof resetState === 'string' ? resetState : undefined),
    )
    parent.dispatchEvent(new Event('runtime-follow'))
  }

  const computers = createComputers(route, move, follow, () => live)
  let modelsError = state === 'models'
  let failLogin = state === 'failed' || screen === 'expired' || screen === 'bound'
  let login: RuntimeLoginStatus | undefined
  let fallback: string | null = screen === 'saved' ? move.target.id : null
  const methods: Record<string, (...args: never[]) => unknown> = {
    ...computers.methods,
    ...workspaceMethods(state, follow),
    atlasStartRuntimeLogin: (_team: string, id: string) => {
      const provider =
        computers.instances().find((agent) => agent.id === id)?.provider ??
        (id.includes('claude') ? 'claude-code' : 'codex')

      let phase = state === 'failed' ? 'normal' : state

      if (screen === 'authorize') phase = 'browser'
      if (failLogin) phase = 'failed'
      const retry = login?.state === 'failed' && ['failed', 'unverified'].includes(state)

      login = previewLogin(provider, phase)
      failLogin = false
      if (retry) follow(screen, true)
      else if (login.state === 'failed' && state !== 'failed') follow('expired')
      else if (screen !== 'intro') follow(loginStep(provider, route))

      return login
    },
    atlasGetRuntimeLogin: (_team: string, id: string) => {
      if (login?.state === 'connected') {
        computers.signIn(id)
        if (journey.id === 'desktop' && screen !== 'codex') follow('registered')
        if (journey.id === 'personal') follow('homeReady')
        if (journey.id === 'first' && screen !== 'intro') follow('first')
        if (screen === 'intro')
          follow('intro', state === 'later' && id === codex.id ? 'personalReady' : 'normal')
        if (journey.id === 'pending') follow('restoredBot', 'claudeChat')
      }

      return login
    },
    atlasSubmitRuntimeLoginCode: (_team: string, _id: string, _attempt: string, value: string) => {
      if (login?.step?.kind === 'choose') {
        follow('authorize')
        login = previewLogin('opencode', value === 'Anthropic' ? 'input' : 'browser')

        return login
      }
      if (!login) throw new Error('Sign in before submitting a sample code.')
      const submitted = { ...login, codeSubmitted: true }

      login = { ...login, state: value === 'sign-out' ? 'signed_out' : 'connected' }

      return submitted
    },
    atlasCancelRuntimeLogin: noop,
    atlasGetRuntimeModelConfig: (_team: string, id: string, pick: SessionConfigPick) => {
      if (modelsError) {
        modelsError = false
        throw new Error('Sample model list unavailable')
      }

      return modelConfig(id, pick)
    },
    atlasGetRuntimeFallback: () => ({ fallbacks: fallback ? { [claude.id]: fallback } : {} }),
    atlasPutRuntimeFallback: (_team: string, _id: string, id: string | null) => {
      fallback = id
    },
    agentCheckConversationMove: (_session: string, _team: string, id: string) =>
      id === claude.id
        ? { ...move.check, impact: { unchanged: true }, projectDestination: undefined }
        : move.check,
    agentMoveConversationRuntime: () => ({
      runtimeId: move.target.id,
      runtimeLabel: move.target.label,
      agentRuntime: move.target.provider,
    }),
    agentGetConversation: () => ({ timelineEvents: [] }),
  }

  let started = 'teamChat'

  mockTransport(
    methods,
    state,
    () => ({ ...firstSettings(route), chiefBotId: 'bot', dmChannelId: 'dm', chiefName: 'Mochi' }),
    (id, connection) => {
      started = chatState(id, connection)
    },
  )
  let unverified = state === 'unverified'

  function approve() {
    if (
      login?.state === 'awaiting_authorization' &&
      (login.verificationUri || login.step?.kind === 'browser')
    ) {
      if (unverified) {
        unverified = false
        login = {
          ...login,
          state: 'failed',
          error: 'OpenCode did not confirm a signed-in account. Try again.',
        }
      } else login = { ...login, state: 'connected' }
    }
  }
  const click = (e: MouseEvent) => {
    const button = e.target instanceof Element ? e.target.closest('button, a') : null

    if (button instanceof HTMLAnchorElement) {
      e.preventDefault()
      approve()
    }
    if (!button) return
    if (button.textContent === 'Done' && journey.id === 'join')
      parent.location.hash = link('join', 2)
    if (button.textContent === 'Done' && journey.id === 'desktop' && login?.state === 'connected')
      parent.location.hash = link('desktop', 4)
    if (button.textContent === 'Retry') computers.retryConnection()
  }

  document.addEventListener('click', click, true)

  return {
    route,
    follow,
    move,
    instances: computers.instances,
    selectedChat: () => started,
    getBot: () => bot,
    rememberBot: (value?: FirstBotSetup) => {
      bot = value
    },
    expiresAt: Date.now() + (state === 'expired' ? -1000 : 300000),
    dispose() {
      live = false
      document.removeEventListener('click', click, true)
    },
  }
}

export type Sample = ReturnType<typeof install>
