import '../workspace-client'
import { buildAtlasError } from '../../host/atlas/error'

import { teamKey, user } from './samples'

import type { BotImportPreview, BotImportTarget } from '../api/bot-import-types'
import type { FirstBotSetup, ProactiveSettings } from '../api/proactive'
import type { AgentProvider, RuntimeLoginStatus } from '../types/runtime'

const expiresAt = new Date(Date.now() + 900_000).toISOString()

export const join = { token: 'EXAMPLE', apiUrl: 'https://gallery.invalid', expiresAt }
export function noop() {
  // Preview-only mutations are discarded when leaving a step.
}
const originalApi = window.api
const nativeFetch = window.fetch.bind(window)

export function previewLogin(provider: AgentProvider, state: string): RuntimeLoginStatus {
  const base = { attemptId: 'demo', expiresAt, state: 'awaiting_authorization' } as const

  if (state === 'failed')
    return {
      ...base,
      state: 'failed',
      error: 'This sign-in code has expired. Try again to get a new code.',
    }
  if (state === 'starting' || state === 'installing')
    return { ...base, state: 'starting', installing: state === 'installing' ? true : undefined }
  if (provider === 'claude-code') return { ...base, authorizationUrl: 'https://claude.ai/gallery' }
  if (provider === 'codex')
    return {
      ...base,
      userCode: 'DEMO-1234',
      verificationUri: 'https://auth.openai.com/codex/device',
    }
  if (state === 'input')
    return { ...base, step: { kind: 'input', message: 'Enter a provider API key', secret: true } }
  if (state === 'browser')
    return {
      ...base,
      step: {
        kind: 'browser',
        url: 'https://provider.example/authorize',
        instructions: 'Code: DEMO-1234',
      },
    }
  const names = [
    'OpenAI',
    'Anthropic',
    'Google',
    'OpenRouter',
    'GitHub Copilot',
    'Mistral',
    'Groq',
    'Together AI',
  ]

  return {
    ...base,
    step: {
      kind: 'choose',
      message: 'Choose a model provider',
      options: names
        .slice(0, state === 'search' ? names.length : 3)
        .map((label) => ({ label, value: label })),
    },
  }
}

function bundle(target: BotImportTarget, applied = false): BotImportPreview {
  return {
    id: 'demo',
    digest: 'preview',
    expiresAt,
    target,
    manifest: {
      bots: [
        {
          key: 'mochi',
          name: 'Mochi',
          instructions: 'Help the team review launch notes.',
          memories: ['The team works in Makassar.'],
          skills: [],
          files: [],
          schedules: [],
          manualTasks: [],
        },
      ],
      chats: [],
    },
    items: [
      {
        key: 'mochi',
        kind: 'bot',
        sessionId: 'bot',
        state: applied ? 'applied' : 'pending',
        warnings: [],
      },
    ],
  }
}

export function workspaceMethods(state: string, follow: (step: string) => void) {
  return {
    apiUrlSync: () => 'https://gallery.invalid',
    localRuntimeGetState: () => null,
    instaboxAccounts: () => [],
    atlasListTeamMembers: () => [
      user,
      { ...user, id: 'nadia', name: 'Nadia', username: 'nadia' },
      { ...user, id: 'raka', name: 'Raka', username: 'raka' },
    ],
    atlasListRuntimeQuotas: () => [],
    atlasGetRuntimeInstanceStatus: () => ({ online: true }),
    atlasPairExternalRuntime: (_team: string, input: { replaceRuntimeId?: string }) => {
      if (state === 'duplicate' && !input.replaceRuntimeId)
        throw buildAtlasError('Already connected', 'runtime_already_connected', {
          runtimeId: 'external',
        })

      return { replaced: Boolean(input.replaceRuntimeId), label: 'studio.example' }
    },
    atlasListProviderConnections: () => {
      if (state === 'checkingKey') return new Promise<never>(noop)
      if (state === 'revoked' || state === 'admin') return Promise.resolve([])

      return Promise.resolve([{ ...teamKey, canManage: state === 'personalModel' }])
    },
    atlasCreateProviderConnection: () => teamKey,
    atlasUpdateProviderConnectionAccess: noop,
    atlasUpdateProviderConnection: () => teamKey,
    localShareGet: () => ({
      share: { level: 'approve', everyone: false, userIds: [] },
      managerIds: [],
    }),
    localShareSet: noop,
    boxSetAccess: noop,
    deviceAccessHistory: () => ({ entries: [], nextCursor: null }),
    agentSaveGrokExportSkill: noop,
    agentChooseBotImport: (target: BotImportTarget) => {
      follow('bundle')

      return bundle(target)
    },
    agentApplyBotImport: (target: BotImportTarget) => bundle(target, true),
    agentGetBotImportStatus: (target: BotImportTarget) => bundle(target, true),
    agentListConversations: () => ({
      conversations: [
        {
          sessionId: 'bot',
          title: 'Mochi',
          avatar: '07-ada',
          isOwner: true,
          lastActiveAt: expiresAt,
        },
      ],
    }),
    agentCreateBot: () => ({ sessionId: 'bot', title: 'Mochi', avatar: 'Mochi' }),
    agentCreateChannel: () => ({ sessionId: 'chat' }),
    agentAddChannelAgent: noop,
    agentStartBotOnboarding: noop,
  }
}

export function mockTransport(
  methods: Record<string, (...args: never[]) => unknown>,
  state: string,
  settings: () => ProactiveSettings,
  started: (id?: string, connection?: string, bot?: FirstBotSetup) => void,
) {
  // Fail closed in this document, including workspace helpers that bypass window.api.
  window.api = new Proxy(originalApi, {
    get(_target, key) {
      if (typeof key !== 'string') return
      if (key === 'apiUrlSync') return methods[key]
      if (Object.hasOwn(methods, key))
        return (...args: never[]) => Promise.resolve().then(() => methods[key](...args))
      if (key.startsWith('on')) return () => noop

      return () => Promise.reject(new Error(`Missing runtime gallery fixture: ${key}`))
    },
  })
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href)

    if (url.pathname.endsWith('/checkouts'))
      return Response.json(
        {
          canWorktree: true,
          refs: ['main', 'release'],
          worktrees: [{ path: '/projects/design', branch: 'design', unavailable: false }],
        },
        { status: state === 'error' ? 503 : 200 },
      )
    if (url.pathname.endsWith('/models/refresh')) return Response.json({ changed: false })
    if (url.pathname.endsWith('/proactive')) return Response.json(settings())
    if (url.pathname.endsWith('/proactive/introduction')) {
      const body =
        typeof init?.body === 'string'
          ? (JSON.parse(init.body) as {
              runtimeId?: string
              providerConnectionId?: string
              firstBot?: FirstBotSetup
            })
          : {}

      started(body.runtimeId, body.providerConnectionId, body.firstBot)

      return Response.json({ started: Boolean(body.runtimeId) })
    }
    if (
      url.origin === location.origin &&
      !url.pathname.startsWith('/_') &&
      (!init?.method || init.method === 'GET')
    )
      return nativeFetch(input, init)
    throw new Error('This preview only uses sample data.')
  }
}
