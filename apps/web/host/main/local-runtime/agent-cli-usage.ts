import path from 'node:path'

import { readAccountKey } from './agent-account.ts'
import { homeOf } from './agent-cli-apps.ts'
import { readClaudeCredential, readClaudeRuntimeLogin, readJson } from './agent-cli.ts'

import type { LocalAgentProvider } from './providers.ts'

const USAGE_TIMEOUT_MS = 10_000
const MAX_USAGE_BYTES = 200_000

type UsageRequest = { url: string; headers: Record<string, string> }

async function codexUsageRequest(
  home: string,
  env: NodeJS.ProcessEnv,
): Promise<UsageRequest | null> {
  const auth = await readJson(path.join(env.CODEX_HOME ?? path.join(home, '.codex'), 'auth.json'))

  if (auth?.auth_mode === 'apikey') return null
  const tokens = auth?.tokens as { access_token?: unknown; account_id?: unknown } | undefined

  if (typeof tokens?.access_token !== 'string' || !tokens.access_token) return null
  const account = typeof tokens.account_id === 'string' ? tokens.account_id : ''

  return {
    url: 'https://chatgpt.com/backend-api/wham/usage',
    headers: {
      authorization: `Bearer ${tokens.access_token}`,
      ...(account ? { 'chatgpt-account-id': account } : {}),
    },
  }
}

async function claudeUsageRequest(
  home: string,
  env: NodeJS.ProcessEnv,
): Promise<UsageRequest | null> {
  if (await readClaudeRuntimeLogin(home, env)) return null
  const credential = await readClaudeCredential(home, env)
  const oauth = credential?.claudeAiOauth as { accessToken?: unknown } | undefined

  if (typeof oauth?.accessToken !== 'string' || !oauth.accessToken) return null

  return {
    url: 'https://api.anthropic.com/api/oauth/usage',
    headers: {
      authorization: `Bearer ${oauth.accessToken}`,
      'anthropic-beta': 'oauth-2025-04-20',
    },
  }
}

/** Where this computer keeps the credential, and what the provider wants to see
 *  with it. Null when nothing is signed in. */
function usageRequest(
  provider: LocalAgentProvider,
  env: NodeJS.ProcessEnv,
): Promise<UsageRequest | null> {
  const home = homeOf(env)

  if (provider === 'codex') return codexUsageRequest(home, env)
  if (provider === 'claude-code') return claudeUsageRequest(home, env)

  return Promise.resolve(null)
}

/** Asks the provider what is left of this computer's own account. It runs here,
 *  not in Ngertiin, because the credential is here — and because the rate limit it
 *  spends is this person's, not a shared one. Every failure reports nothing:
 *  usage is decoration, never a reason to call the agent broken, and the token
 *  must never reach a log. */
export async function readAgentUsage(
  provider: LocalAgentProvider,
  env: NodeJS.ProcessEnv,
  expectedAccountKey?: string,
): Promise<unknown> {
  if (expectedAccountKey && (await readAccountKey(provider, env)) !== expectedAccountKey) return
  const request = await usageRequest(provider, env)

  if (!request) return
  try {
    const response = await fetch(request.url, {
      headers: request.headers,
      redirect: 'error',
      signal: AbortSignal.timeout(USAGE_TIMEOUT_MS),
    })

    if (!response.ok || Number(response.headers.get('content-length')) > MAX_USAGE_BYTES) {
      await response.body?.cancel()

      return
    }
    const reader = response.body?.getReader()

    if (!reader) return
    const decoder = new TextDecoder()
    let size = 0
    let body = ''

    try {
      for (;;) {
        const chunk = await reader.read()

        if (chunk.done) break
        if (!(chunk.value instanceof Uint8Array)) return
        size += chunk.value.byteLength
        if (size > MAX_USAGE_BYTES) {
          await reader.cancel()

          return
        }
        body += decoder.decode(chunk.value, { stream: true })
      }
      body += decoder.decode()
    } finally {
      reader.releaseLock()
    }
    if (provider === 'claude-code' && (await readClaudeRuntimeLogin(homeOf(env), env))) return
    if (expectedAccountKey && (await readAccountKey(provider, env)) !== expectedAccountKey) return

    return JSON.parse(body) as unknown
  } catch {
    return
  }
}
