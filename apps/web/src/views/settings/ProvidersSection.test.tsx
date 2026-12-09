import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const providers = [
  {
    connectionId: '44444444-4444-4444-8444-444444444444',
    teamId: 'team-1',
    ownerId: 'admin-1',
    scope: 'org' as const,
    provider: 'anthropic-api' as const,
    billingMode: 'api_key' as const,
    backing: 'control_plane_proxy' as const,
    label: 'Org Anthropic',
    status: 'ready' as const,
    hasSecret: true,
    canManage: true,
    access: { everyone: false, userIds: ['user-a'], managerIds: [] },
    createdAt: '2026-12-07T00:00:00Z',
    updatedAt: '2026-12-07T00:00:00Z',
  },
  {
    connectionId: '11111111-1111-4111-8111-111111111111',
    teamId: 'team-1',
    ownerId: 'admin-1',
    scope: 'org' as const,
    provider: 'codex' as const,
    billingMode: 'subscription' as const,
    backing: 'vps_org_slot' as const,
    label: 'Team Codex',
    status: 'ready' as const,
    hasSecret: false,
    canManage: true,
    access: { everyone: false, userIds: ['user-a'], managerIds: [] },
    slotRef: { hostId: 'org-vps-1', slotId: '11111111-1111-4111-8111-111111111111', planLabel: 'Team Pro' },
    runtime: { activeTurns: 1, maxConcurrentTurns: 4 },
    createdAt: '2026-12-07T00:00:00Z',
    updatedAt: '2026-12-07T00:00:00Z',
  },
  {
    connectionId: '22222222-2222-4222-8222-222222222222',
    teamId: 'team-1',
    ownerId: 'admin-1',
    scope: 'personal' as const,
    provider: 'openai-api' as const,
    billingMode: 'api_key' as const,
    backing: 'control_plane_proxy' as const,
    label: 'My OpenAI',
    status: 'ready' as const,
    hasSecret: true,
    canManage: true,
    createdAt: '2026-12-07T00:00:00Z',
    updatedAt: '2026-12-07T00:00:00Z',
  },
  {
    connectionId: '33333333-3333-4333-8333-333333333333',
    teamId: 'team-1',
    ownerId: 'admin-1',
    scope: 'personal' as const,
    provider: 'codex' as const,
    billingMode: 'subscription' as const,
    backing: 'local_device' as const,
    label: 'Mac Zero-Trust Codex',
    status: 'ready' as const,
    hasSecret: false,
    canManage: true,
    createdAt: '2026-12-07T00:00:00Z',
    updatedAt: '2026-12-07T00:00:00Z',
  },
]

;(dom as unknown as { api: Record<string, unknown> }).api = {
  atlasListProviderConnections: async () => providers,
  atlasCreateProviderConnection: async () => providers[0],
  atlasUpdateProviderConnection: async () => providers[0],
  atlasUpdateProviderConnectionAccess: async () => providers[0],
  atlasDeleteProviderConnection: async () => {},
}

const { ProvidersSection } = await import('./ProvidersSection')
const { createRoot } = await import('react-dom/client')

test('AI Providers lists only the org API keys: no subscriptions, personal providers or sandbox', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })

  try {
    await act(async () => {
      root.render(
        createElement(
          QueryClientProvider,
          { client },
          createElement(ProvidersSection, {
            team: { id: 'team-1', role: 'ADMINISTRATOR' } as never,
          }),
        ),
      )
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30))
    })

    const text = container.textContent ?? ''

    assert.match(text, /AI Providers/)
    assert.match(text, /API keys/)
    assert.match(text, /Org Anthropic/)
    assert.match(text, /Anthropic · Org Shared \(API Key\)/)
    assert.match(text, /Shared with 1 member/)
    assert.match(text, /Share with…/)
    assert.doesNotMatch(text, /Team Codex/)
    assert.doesNotMatch(text, /My OpenAI/)
    assert.doesNotMatch(text, /Mac Zero-Trust Codex/)
    assert.doesNotMatch(text, /Personal Providers/)
    assert.doesNotMatch(text, /Sandbox/)
  } finally {
    await act(() => root.unmount())
    client.clear()
  }
})
