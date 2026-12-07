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

test('AI Providers page separates Team / Org Providers and My Personal Providers with source & billing badges', async () => {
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
    assert.match(text, /Team \/ Org Providers/)
    assert.match(text, /My Personal Providers/)
    assert.match(text, /Team Codex/)
    assert.match(text, /Codex · Org Shared \(Subscription\)/)
    assert.match(text, /Shared with 1 member/)
    assert.match(text, /Plan: Team Pro/)
    assert.match(text, /Active turns: 1\/4/)
    assert.match(text, /Reconnect/)
    assert.match(text, /Share with…/)
    assert.match(text, /My OpenAI/)
    assert.match(text, /OpenAI · Personal \(API Key\)/)
    assert.match(text, /Only you/)
  } finally {
    await act(() => root.unmount())
    client.clear()
  }
})
