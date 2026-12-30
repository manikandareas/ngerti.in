import { createHmac } from 'node:crypto'
import { existsSync } from 'node:fs'
import path from 'node:path'

import { envValue } from './agent-cli-apps.ts'
import { shimEnv } from './providers.ts'
import { shellGuardEnv } from './shell-guard.ts'

import type { LocalAgentProvider } from './providers.ts'

export type LocalAgentAdapter = {
  /** The adapter's ACP entry point, run on Electron's own Node. */
  entry: string
  /** ngertiin-runtime's stdio bridge to the Ngertiin MCP endpoints. */
  bridge: string
  version: string
}

export type LocalRuntimeBundle = {
  root: string
  openab: string
  adapters: Partial<Record<LocalAgentProvider, LocalAgentAdapter>>
  openabCommit?: string
}

export type LocalRuntimeLaunch = {
  provider: LocalAgentProvider
  bundle: LocalRuntimeBundle
  adapter: LocalAgentAdapter
  /** The Electron binary; runs the adapter and the MCP bridge as Node. */
  nodeExecPath: string
  /** The user's own `claude` or `codex`. */
  cliPath: string
  /** A home of Ngertiin's own that keeps only the user's login, so their personal config stays out. */
  agentHome: string
  workspace: string
  openabHome: string
  port: number
  authKey: string
  /** The user's own login environment, filtered to what a coding agent needs. */
  env: NodeJS.ProcessEnv
  /** A machine Ngertiin made (a Box, a managed runtime's pod), never a person's computer. */
  ownsMachine?: boolean
  /** A custom provider's key: in openab's environment, passed on by name, never in its config. */
  secretEnv?: Record<string, string>
}

const AGENT_ENV_PASSTHROUGH = [
  'HOME',
  'PATH',
  'USER',
  'LOGNAME',
  'SHELL',
  'LANG',
  'LC_ALL',
  'TMPDIR',
  'TERM',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
  'HTTPS_PROXY',
  'HTTP_PROXY',
  'NO_PROXY',
  'https_proxy',
  'http_proxy',
  'no_proxy',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'SystemRoot',
  'SystemDrive',
  'WINDIR',
  'ProgramFiles',
  'ProgramFiles(x86)',
  'ProgramW6432',
  'TEMP',
  'TMP',
  'ComSpec',
  'PATHEXT',
  // A Linux Box with a desktop pool: the adapter adds a per-session ngertiin-desktop server.
  'NGERTIIN_DESKTOP_SESSION',
  'NGERTIIN_DESKTOP_POOL',
  'NGERTIIN_DESKTOP_POOL_SIZE',
]

/** Must match `deriveRuntimeControlKey` in the backend and `ngertiin-runtime-start`. */
export function deriveControlKey(authKey: string): string {
  return createHmac('sha256', authKey).update('ngertiin-runtime-control-v1').digest('hex')
}

function tomlString(value: string): string {
  return JSON.stringify(value)
}

type AgentCliLaunch = Pick<LocalRuntimeLaunch, 'provider' | 'cliPath' | 'agentHome' | 'env'>

/** Ngertiin sessions run as the team's agent, never with the owner's personal config or connectors. */
function providerEnv(launch: AgentCliLaunch): Record<string, string> {
  if (launch.provider === 'codex')
    return { CODEX_PATH: launch.cliPath, CODEX_HOME: launch.agentHome }
  if (launch.provider !== 'claude-code') return shimEnv(launch.cliPath, launch.agentHome)

  return {
    CLAUDE_CODE_EXECUTABLE: launch.cliPath,
    CLAUDE_CONFIG_DIR: launch.agentHome,
    // On macOS reuse the terminal's Keychain entry, without loading its settings.
    // Claude uses the unsuffixed default entry when this value is empty.
    CLAUDE_SECURESTORAGE_CONFIG_DIR:
      process.platform === 'darwin'
        ? (launch.env.CLAUDE_SECURESTORAGE_CONFIG_DIR ?? launch.env.CLAUDE_CONFIG_DIR ?? '')
        : launch.agentHome,
    ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
  }
}

/** The same filtered login environment for status probes and the running adapter. */
export function agentCliEnv(launch: AgentCliLaunch): Record<string, string> {
  const passthrough = Object.fromEntries(
    AGENT_ENV_PASSTHROUGH.flatMap((key) => {
      // A copied Windows environment keeps its own casing, such as Path.
      const value = envValue(launch.env, key)

      return value ? [[key, value]] : []
    }),
  )

  return {
    ...passthrough,
    // On Windows homedir() prefers USERPROFILE. CLI probes and login must
    // see the same files as the adapter, even before a session is created.
    ...(process.platform === 'win32'
      ? {
          HOME: launch.agentHome,
          USERPROFILE: launch.agentHome,
          APPDATA: path.join(launch.agentHome, 'AppData', 'Roaming'),
          LOCALAPPDATA: path.join(launch.agentHome, 'AppData', 'Local'),
        }
      : {}),
    ...providerEnv(launch),
    ELECTRON_RUN_AS_NODE: '1',
  }
}

export function agentEnv(launch: LocalRuntimeLaunch): Record<string, string> {
  return {
    ...agentCliEnv(launch),
    MCP_TOOL_TIMEOUT: '1800000',
    MCP_TIMEOUT: '30000',
    NGERTIIN_MCP_BRIDGE: launch.adapter.bridge,
    ...(process.platform === 'darwin'
      ? { NGERTIIN_CUA_PERMISSION_CLIENT: path.join(launch.bundle.root, 'cua-permission') }
      : {}),
    ...(process.platform === 'win32' ? { NGERTIIN_SESSION_HOME_ROOT: launch.agentHome } : {}),
    NGERTIIN_RUNTIME_WORKSPACE: launch.workspace,
    ...shellGuardEnv(launch),
  }
}

export function openabConfigToml(launch: LocalRuntimeLaunch): string {
  return [
    '[agent]',
    `command = ${tomlString(launch.nodeExecPath)}`,
    `args = [${tomlString(launch.adapter.entry)}]`,
    `working_dir = ${tomlString(launch.workspace)}`,
    `inherit_env = ${JSON.stringify(Object.keys(launch.secretEnv ?? {}))}`,
    '',
    '[agent.env]',
    ...Object.entries(agentEnv(launch)).map(([key, value]) => {
      // Windows supplies ProgramFiles(x86), which is not a bare TOML key.
      const name = /^[A-Za-z0-9_-]+$/u.test(key) ? key : tomlString(key)

      return `${name} = ${tomlString(value)}`
    }),
    '',
    '[pool]\nsession_ttl_hours = 1\n', // idle agents (~250 MB each) exit after 1 h, not 4
  ].join('\n')
}

/**
 * The agent's own sign-in, run by openab when Ngertiin asks (the same dialog as a
 * cloud agent). openab's child inherits openab's env, so this carries only the
 * command and the provider's config-dir variables, so the login lands in the
 * runtime's own login.
 */
export function agentLoginEnv(launch: LocalRuntimeLaunch): Record<string, string> {
  const name = launch.provider === 'claude-code' ? 'claude' : launch.provider
  const wrapper = path.join(launch.bundle.root, `${name}-login.mjs`)
  const cliEnv = agentCliEnv(launch)

  if (!existsSync(wrapper)) return {}
  // openab's own HOME is isolated; a macOS login still needs the user's Keychain.
  const home = launch.env.HOME ?? ''

  if (process.platform === 'darwin' && !home) return {}
  const prefix =
    process.platform === 'darwin' ? ['/usr/bin/env', `HOME=${home}`, `USERPROFILE=${home}`] : []
  const argv = [
    ...prefix,
    launch.nodeExecPath,
    wrapper,
    ...(launch.provider === 'codex' ? ['--install'] : []),
  ]

  return {
    ...cliEnv,
    ...(launch.provider === 'codex'
      ? { CODEX_EXECUTABLE: launch.cliPath, NGERTIIN_CODEX_AUTH_DIRECTORY: launch.agentHome }
      : {}),
    OPENAB_RUNTIME_LOGIN_COMMAND: argv.some((arg) => /\s/u.test(arg))
      ? JSON.stringify(argv)
      : argv.join(' '),
  }
}

/** openab listens on loopback only; the backend reaches it through the desktop's tunnel. */
export function openabEnv(launch: LocalRuntimeLaunch): Record<string, string> {
  return {
    ...agentLoginEnv(launch),
    PATH: envValue(launch.env, 'PATH') ?? process.env.PATH ?? '',
    OPENAB_DESKTOP_LIFETIME: 'stdin',
    ...(launch.env.USER ? { USER: launch.env.USER } : {}),
    ...(launch.env.SystemRoot ? { SystemRoot: launch.env.SystemRoot } : {}),
    // openab keeps its thread map under $HOME/.openab. The adapter starts with
    // the real HOME for agent login, then isolates each session's tool HOME.
    HOME: launch.openabHome,
    USERPROFILE: launch.openabHome,
    RUST_LOG: 'info',
    GATEWAY_LISTEN: `127.0.0.1:${String(launch.port)}`,
    GATEWAY_ALLOWED_USERS: 'acp_client',
    OPENAB_ACP_ENABLED: 'true',
    OPENAB_RUNTIME_TERMINAL_CWD: launch.workspace,
    OPENAB_RUNTIME_TERMINAL_HOME: launch.agentHome,
    OPENAB_ACP_MCP_SERVERS: 'true',
    OPENAB_ACP_STREAMING: 'true',
    OPENAB_ACP_AUTH_KEY: launch.authKey,
    OPENAB_ACP_CONTROL_KEY: deriveControlKey(launch.authKey),
    OPENAB_ADAPTER_VERSION: launch.adapter.version,
    OPENAB_RUNTIME_LABEL: 'Ngertiin Desktop',
    ...(launch.bundle.openabCommit ? { OPENAB_BUILD_SHA: launch.bundle.openabCommit } : {}),
    ...runtimeJobs(launch),
    ...launch.secretEnv,
  }
}

/**
 * The jobs this runtime offers. Everywhere: the backend's fixed attachment program, bundled,
 * so a turn's files arrive as a list of signed URLs and no program text crosses the wire, and
 * its fixed program that removes an archived conversation's home, given only its id. On a
 * machine Ngertiin made, also `panel`, which runs the script the backend sends, as the runtime
 * image does; never on a person's computer. OpenAB clears a job's environment, so Electron's
 * run-as-Node switch rides in through `env`.
 */
function runtimeJobs(launch: LocalRuntimeLaunch): Record<string, string> {
  const program = (file: string) => path.join(launch.bundle.root, file)
  const job = (name: string, ...args: string[]) => ({
    name,
    argv:
      process.platform === 'win32'
        ? [launch.nodeExecPath, ...args]
        : ['/usr/bin/env', 'ELECTRON_RUN_AS_NODE=1', launch.nodeExecPath, ...args],
    program: args.find((arg) => arg.endsWith('.mjs')) ?? '',
  })
  const jobs = [
    job(
      'attachments',
      program('attachment-job.mjs'),
      ...(process.platform === 'win32'
        ? ['--local-root', path.join(launch.workspace, '.ngertiin-attachments')]
        : []),
    ),
    job('session-homes', program('session-home-reclaim-job.mjs')),
    ...(launch.ownsMachine
      ? [job('panel', '--max-old-space-size=512', program('panel-job.mjs'))]
      : []),
  ].filter(({ program }) => existsSync(program))

  if (jobs.length === 0) return {}

  return {
    OPENAB_RUNTIME_JOBS:
      process.platform === 'win32' ||
      jobs.some(({ argv }) => argv.some((arg) => /[\s;]/u.test(arg)))
        ? JSON.stringify(Object.fromEntries(jobs.map(({ name, argv }) => [name, argv])))
        : jobs.map(({ name, argv }) => `${name}=${argv.join(' ')}`).join(';'),
    // The dashboard panel execution budget, as in the runtime image.
    ...(jobs.some(({ name }) => name === 'panel')
      ? { OPENAB_RUNTIME_JOB_MAX_TIMEOUT_MS: '300000' }
      : {}),
  }
}

export { bundleFromManifest, readBundle } from './bundle-manifest.ts'
