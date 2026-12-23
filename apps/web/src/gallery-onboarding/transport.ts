import '../workspace-client'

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

export function mockTransport(methods: Record<string, (...args: never[]) => unknown>) {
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

    if (
      url.origin === location.origin &&
      !url.pathname.startsWith('/_') &&
      (!init?.method || init.method === 'GET')
    )
      return nativeFetch(input, init)
    throw new Error('This preview only uses sample data.')
  }
}
