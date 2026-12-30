import { createHash as ngertiinInstructionHash } from 'node:crypto'
import { sanitizeShellEnv } from '../provider-slot.mjs'
import { ngertiinSessionHomeEnv } from '../session-home.mjs'

// Codex restores the original developer message from history. Its keyed application
// context delivers changes as developer messages without rewriting the user's input.
export function ngertiinCodexRestoredContext(request) {
  const instructions = request._meta?.['ai.ngertiin/codex']?.developerInstructions
  if (!request.sessionId || typeof instructions !== 'string') return

  // The pinned Codex clips each entry at 4,000 UTF-8 bytes. Version the entire
  // ordered set so a deletion or a partial edit also supersedes the previous set.
  const text = `The following Ngertiin instructions replace all earlier Ngertiin instructions for this session.\n\n${instructions}`
  const revision = ngertiinInstructionHash('sha256').update(text).digest('hex').slice(0, 16)
  const parts = []
  let value = ''
  let bytes = 0

  for (const [word] of text.matchAll(/\S{1,900}|\s{1,900}/gu)) {
    const size = Buffer.byteLength(word)
    if (bytes + size > 3600) {
      parts.push(value)
      value = ''
      bytes = 0
    }
    value += word
    bytes += size
  }
  parts.push(value)

  return Object.fromEntries(
    parts.map((part, index) => [
      `ngertiin_${revision}_${String(index).padStart(4, '0')}`,
      { kind: 'application', value: part },
    ]),
  )
}

// Applied to thread/start and thread/resume on every ACP new/load/resume.
// Never change process.env: concurrent conversations have different principals.
export function ngertiinCodexSessionConfig(config, meta, processEnv = process.env) {
  const context = meta?.['ai.ngertiin/codex']
  if (!context) return config
  const allowed = new Set([
    'NGERTIIN_TOKEN',
    'NGERTIIN_BACKEND_URL',
    'NGERTIIN_WEB_URL',
    'NGERTIIN_TEAM_ID',
    'TEAM',
    'NGERTIIN_SESSION_ID',
    'NGERTIIN_SESSION_ACTOR',
    'NGERTIIN_PLAN_API_BASE',
    'NGERTIIN_PLAN_API_TOKEN',
  ])
  const env = Object.fromEntries(
    Object.entries(context.env ?? {}).filter(
      ([key, value]) => allowed.has(key) && typeof value === 'string',
    ),
  )
  // Preserve CLI discovery and the runtime home without inheriting transport
  // keys or unrelated credentials from an adapter process environment.
  const baseline = Object.fromEntries(
    // These budgets come from the managed runtime's [agent.env], never from
    // actor metadata. Codex otherwise drops them with inherit: 'none'.
    // BASH_ENV (and ZDOTDIR for zsh) sources runtime-guard.sh, which refreshes
    // per-turn credentials, and GOFLAGS/MAKEFLAGS keep a build's process tree from
    // adding up to the container limit.
    [
      'PATH',
      'HOME',
      'USER',
      'LANG',
      'LC_ALL',
      'TERM',
      'TMPDIR',
      'GOMEMLIMIT',
      'NODE_OPTIONS',
      'GOFLAGS',
      'MAKEFLAGS',
      'BASH_ENV',
      'ZDOTDIR',
      'OPENAB_CREDENTIALS_DIR',
      // Windows itself needs these: PowerShell will not start without SystemRoot.
      'SystemRoot',
      'WINDIR',
      'TEMP',
      'TMP',
      'SHELL',
      'SHLVL',
      'SystemDrive',
      'ComSpec',
      'PATHEXT',
    ]
      .filter((key) => typeof processEnv[key] === 'string')
      .map((key) => [key, processEnv[key]]),
  )
  return {
    ...config,
    developer_instructions:
      typeof context.developerInstructions === 'string' ? context.developerInstructions : '',
    // Codex sizes the available-skills catalog at 2% of the model's context window by
    // default — 5,440 tokens at 272k — and truncates descriptions to fit, which cuts most
    // of a team's skills in half. Ngertiin pays for the catalog on every turn either way, so
    // a session asks for Codex's own ceiling instead; a catalog past it is still shared
    // fairly, and every name and locator is kept. Thread config outranks the account's
    // config.toml, and unlike a baked one it survives the home volume.
    skills: { ...config.skills, max_context_tokens: 10_000 },
    shell_environment_policy: {
      inherit: 'none',
      set: sanitizeShellEnv({ ...baseline, ...env, ...ngertiinSessionHomeEnv(env, processEnv) }),
    },
    // Codex's Browser plugin drives only the Codex App's own browser (`iab`), which
    // never exists here, so every call fails with "Browser is not available: iab".
    // The account syncs it in when the owner enabled it in the App; Codex lets a
    // per-plugin setting outrank that account state only while `_default` is set,
    // so one is supplied when absent. Ngertiin's browser is local_browser.
    plugins: {
      ...config.plugins,
      _default: config.plugins?._default ?? { enabled: true },
      'browser@openai-bundled': { enabled: false },
      'browser@openai-curated-remote': { enabled: false },
    },
    mcp_servers: Object.fromEntries(
      Object.entries(config.mcp_servers ?? {}).map(([name, server]) => [
        name,
        { ...server, tool_timeout_sec: 1800 },
      ]),
    ),
  }
}

// The session home each thread was last opened with by this adapter process.
const ngertiinThreadHomes = new Map()

function ngertiinThreadHome(meta, processEnv) {
  const env = meta?.['ai.ngertiin/codex']?.env ?? {}
  const { NGERTIIN_SESSION_ID, NGERTIIN_SESSION_ACTOR } = env
  return ngertiinSessionHomeEnv({ NGERTIIN_SESSION_ID, NGERTIIN_SESSION_ACTOR }, processEnv).HOME ?? ''
}

// App Server ignores a resume's config while a subscription holds the loaded
// thread. When the acting principal's home changed since this process last
// opened the thread, release the subscription first so the idle thread is
// rebuilt with the new config. Any other reload keeps the thread as it is.
export async function ngertiinReleaseMovedThread(client, threadId, meta, processEnv = process.env) {
  const home = ngertiinThreadHome(meta, processEnv)
  const last = ngertiinThreadHomes.get(threadId)
  ngertiinThreadHomes.set(threadId, home)
  if (last !== undefined && last !== home)
    await client.threadUnsubscribe({ threadId }).catch(() => {})
}

export function ngertiinRememberThreadHome(threadId, meta, processEnv = process.env) {
  ngertiinThreadHomes.set(threadId, ngertiinThreadHome(meta, processEnv))
}
