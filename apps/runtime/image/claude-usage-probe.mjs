// In-place Claude subscription usage probe using `@anthropic-ai/claude-agent-sdk`.
//
// Replaces direct `fetch('https://api.anthropic.com/api/oauth/usage')` and never reads
// OAuth tokens from `.credentials.json`. Instead, it starts a short-lived SDK `query()`
// with a never-yielding prompt (so no inference request is ever sent to Anthropic), reads
// `initializationResult()` + `usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET`,
// and immediately aborts the child process.
import { createHash } from 'node:crypto'
import { access, readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const DEFAULT_SDK_CANDIDATES = [
  '/opt/ngertiin-claude-agent-acp/node_modules/@anthropic-ai/claude-agent-sdk/sdk.mjs',
]

async function readJson(filePath) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'))
  } catch {
    return null
  }
}

async function fileExists(filePath) {
  try {
    await access(filePath)
    return true
  } catch {
    return false
  }
}

async function hasManagedMcpConfig(platform = process.platform) {
  const managedPath =
    platform === 'darwin'
      ? '/Library/Application Support/ClaudeCode/managed-mcp.json'
      : platform === 'win32'
        ? 'C:\\Program Files\\ClaudeCode\\managed-mcp.json'
        : '/etc/claude-code/managed-mcp.json'
  return fileExists(managedPath)
}

async function resolveClaudeSdkModule(sdkPathOverride) {
  const candidates = [
    ...(sdkPathOverride ? [sdkPathOverride] : []),
    ...(process.env.NGERTIIN_CLAUDE_SDK_PATH ? [process.env.NGERTIIN_CLAUDE_SDK_PATH] : []),
    ...DEFAULT_SDK_CANDIDATES,
  ]
  for (const candidate of candidates) {
    if (await fileExists(candidate)) {
      return import(pathToFileURL(candidate).href)
    }
  }
  return import('@anthropic-ai/claude-agent-sdk')
}

function waitForAbort(signal) {
  if (signal.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    signal.addEventListener('abort', () => resolve(), { once: true })
  })
}

function hasApiKeySource(account) {
  return typeof account?.apiKeySource === 'string' && account.apiKeySource.length > 0 && account.apiKeySource !== 'none'
}

function isSignedOutAccount(account) {
  if (!account || typeof account !== 'object') return false
  if (typeof account.apiProvider === 'string' && account.apiProvider !== 'firstParty') return false
  if (account.tokenSource !== 'none') return false
  return !hasApiKeySource(account) && !account.email && !account.subscriptionType
}

/**
 * Probes Claude subscription quota through the official Claude Agent SDK control API.
 * Returns `{ usage, plan?, accountKey? }` or `{ error, asked? }`.
 */
export async function probeClaudeUsageWithSdk(options = {}) {
  const home = options.home ?? homedir()
  const configDir = options.configDir ?? process.env.CLAUDE_CONFIG_DIR ?? join(home, '.claude')
  const timeoutMs = options.timeoutMs ?? 20_000

  // An explicit API key in Claude's settings outranks any subscription sign-in and has no plan windows.
  const settings = await readJson(join(configDir, 'settings.json'))
  if (typeof settings?.env?.ANTHROPIC_API_KEY === 'string' && settings.env.ANTHROPIC_API_KEY) {
    return { error: 'Subscription usage is unavailable for API-key runtimes' }
  }

  const sdk = options.sdk ?? (await resolveClaudeSdkModule(options.sdkPath))
  if (typeof sdk?.query !== 'function') {
    return { error: 'Claude Agent SDK is unavailable for usage lookup' }
  }

  const managedMcp = await hasManagedMcpConfig(options.platform)
  const abortController = new AbortController()
  const timer = setTimeout(() => abortController.abort(), timeoutMs)
  let asked = false

  try {
    const prompt = (async function* () {
      await waitForAbort(abortController.signal)
    })()

    const q = sdk.query({
      prompt,
      options: {
        persistSession: false,
        abortController,
        settingSources: ['user'],
        settings: { disableAllHooks: true },
        allowedTools: [],
        mcpServers: {},
        ...(managedMcp ? {} : { strictMcpConfig: true }),
        ...(options.executablePath ? { pathToClaudeCodeExecutable: options.executablePath } : {}),
        env: {
          ...process.env,
          HOME: home,
          CLAUDE_CONFIG_DIR: configDir,
          ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
          CLAUDE_CODE_AUTO_CONNECT_IDE: '0',
          CLAUDE_CODE_IDE_SKIP_AUTO_INSTALL: '1',
        },
        stderr: () => {},
      },
    })

    const init = await q.initializationResult()
    const account = init?.account

    if (hasApiKeySource(account)) {
      asked = true
      return { error: 'Subscription usage is unavailable for API-key runtimes', asked }
    }
    if (typeof account?.apiProvider === 'string' && account.apiProvider !== 'firstParty') {
      asked = true
      return { error: 'Usage is managed by the configured model provider', asked }
    }
    if (isSignedOutAccount(account)) {
      asked = true
      return { error: 'Sign in required', asked }
    }

    const usageFn = q?.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET
    if (typeof usageFn !== 'function') {
      return { error: 'Claude Agent SDK does not expose usage lookup' }
    }

    const usageResponse = await usageFn.call(q, { skipBehaviors: true })
    asked = true

    if (!usageResponse?.rate_limits_available || !usageResponse?.rate_limits) {
      return { error: 'Subscription usage is unavailable for this account', asked }
    }

    // Non-secret account identifier for grouping shared-account runtimes (never leaks raw UUID or email).
    const claudeConfig = await readJson(join(home, '.claude.json'))
    const rawAccountId =
      (typeof claudeConfig?.oauthAccount?.accountUuid === 'string' && claudeConfig.oauthAccount.accountUuid) ||
      (typeof account?.email === 'string' && account.email) ||
      ''
    const accountKey = rawAccountId
      ? createHash('sha256').update(`claude-code:${rawAccountId}`).digest('hex').slice(0, 16)
      : undefined
    const plan =
      (typeof usageResponse.subscription_type === 'string' && usageResponse.subscription_type) ||
      (typeof account?.subscriptionType === 'string' && account.subscriptionType) ||
      undefined

    return {
      usage: usageResponse.rate_limits,
      ...(plan ? { plan } : {}),
      ...(accountKey ? { accountKey } : {}),
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { error: message.slice(0, 200), asked }
  } finally {
    clearTimeout(timer)
    if (!abortController.signal.aborted) abortController.abort()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await probeClaudeUsageWithSdk()
  process.stdout.write(`__NGERTIIN_QUOTA__${JSON.stringify(result)}\n`, () => process.exit(0))
}
