/* eslint-disable max-lines, sonarjs/no-duplicate-string -- sample datasets and types for the composer redesign gallery */
import type { AgentProvider } from '../types/runtime'

export type ComposerContextId = 'task' | 'bot' | 'group' | 'project'
export type ComposerPresetId = 'ready' | 'draft' | 'running' | 'banner' | 'readonly'
export type BannerStateId = 'none' | 'offline' | 'signIn' | 'waiting' | 'disk' | 'paused'
export type AuthMode = 'auto' | 'full'
export type FastMode = 'off' | 'on' | 'ultrafast'
export type EffortLevel = 'low' | 'medium' | 'high' | 'max'
export type CheckoutMode = 'root' | 'worktree' | 'existing'

export type DemoAttachment = {
  id: string
  name: string
  kind: 'file' | 'folder' | 'image'
  ext?: string
  thumbUrl?: string
  path: string
}

export type DemoMentionChip = {
  id: string
  kind: 'member' | 'device' | 'session'
  label: string
}

export type DemoQueuedItem = {
  id: string
  text: string
  files: string[]
}

export type DemoComputerGroup = {
  id: string
  name: string
  where: string
  kind: 'local' | 'cloud' | 'shared'
  online: boolean
  sharedBy?: string
  metrics: {
    cpu: number
    memory: number
    disk: number
    capacity: string
  }
  runtimes: DemoRuntimeOption[]
}

export type DemoRuntimeOption = {
  id: string
  computerId: string
  computerName: string
  provider: AgentProvider
  label: string
  status: 'ready' | 'signIn' | 'offline'
  quotaLeft?: number
  quotaReset?: string
  quotaDetail?: string[]
}

export type DemoModelOption = {
  id: string
  name: string
  shortName: string
  provider: string
  description: string
  group: 'latest' | 'more'
  hotkey?: string
  supportsEffort: boolean
  supportsFast: boolean
  supportsUltrafast?: boolean
}

export type DemoCredentialOption = {
  id: string
  label: string
  scope: 'Personal' | 'Team'
  logoLight: string
  logoDark: string
  isNew?: boolean
}

export type DemoAccessComputer = {
  id: string
  label: string
  sublabel: string
  cloud?: boolean
  online: boolean
  isNew?: boolean
}

export type DemoLocalSession = {
  id: string
  source: 'claude-code' | 'codex'
  title: string
  subtitle: string
  updatedAgo: string
}

export type DemoSlashCommand = {
  id: string
  name: string
  description: string
  ngertiin?: boolean
  hint?: string
}

export type DemoMentionOption = {
  id: string
  kind: 'member' | 'device' | 'session'
  label: string
  detail: string
  provider?: AgentProvider
}

export const COMPUTER_GROUPS: DemoComputerGroup[] = [
  {
    id: 'comp-mbp',
    name: 'MacBook Pro',
    where: 'This computer',
    kind: 'local',
    online: true,
    metrics: { cpu: 28, memory: 61, disk: 54, capacity: '12 CPU · 36 GB RAM · 1 TB SSD' },
    runtimes: [
      {
        id: 'rt-mbp-claude',
        computerId: 'comp-mbp',
        computerName: 'MacBook Pro',
        provider: 'claude-code',
        label: 'Claude Code · MacBook Pro',
        status: 'ready',
        quotaLeft: 78,
        quotaReset: '2d 2h',
        quotaDetail: ['5-hour window: 84% left', 'Weekly window: 78% left · resets in 2d 2h'],
      },
      {
        id: 'rt-mbp-codex',
        computerId: 'comp-mbp',
        computerName: 'MacBook Pro',
        provider: 'codex',
        label: 'Codex · MacBook Pro',
        status: 'ready',
        quotaLeft: 64,
        quotaReset: '18h',
        quotaDetail: ['5-hour window: 64% left · resets in 18h', 'Weekly window: 82% left'],
      },
      {
        id: 'rt-mbp-opencode',
        computerId: 'comp-mbp',
        computerName: 'MacBook Pro',
        provider: 'opencode',
        label: 'OpenCode · MacBook Pro',
        status: 'signIn',
      },
    ],
  },
  {
    id: 'comp-studio',
    name: 'Studio Box',
    where: 'Team cloud',
    kind: 'cloud',
    online: true,
    metrics: { cpu: 44, memory: 72, disk: 83, capacity: '8 vCPU · 32 GB RAM · 200 GB NVMe' },
    runtimes: [
      {
        id: 'rt-studio-codex',
        computerId: 'comp-studio',
        computerName: 'Studio Box',
        provider: 'codex',
        label: 'Codex · Studio',
        status: 'ready',
        quotaLeft: 42,
        quotaReset: '4h 15m',
        quotaDetail: ['5-hour window: 42% left · resets in 4h 15m', 'Shared with 2 teammates'],
      },
      {
        id: 'rt-studio-claude',
        computerId: 'comp-studio',
        computerName: 'Studio Box',
        provider: 'claude-code',
        label: 'Claude Code · Studio',
        status: 'ready',
        quotaLeft: 91,
        quotaReset: '5d',
        quotaDetail: ['5-hour window: 95% left', 'Weekly window: 91% left · resets in 5d'],
      },
      {
        id: 'rt-studio-pi',
        computerId: 'comp-studio',
        computerName: 'Studio Box',
        provider: 'pi',
        label: 'Pi · Studio',
        status: 'ready',
      },
    ],
  },
  {
    id: 'comp-mini',
    name: 'Mac mini',
    where: 'Offline · 2h ago',
    kind: 'shared',
    online: false,
    sharedBy: 'Shared by Nadia',
    metrics: { cpu: 0, memory: 0, disk: 41, capacity: '10 CPU · 24 GB RAM' },
    runtimes: [
      {
        id: 'rt-mini-claude',
        computerId: 'comp-mini',
        computerName: 'Mac mini',
        provider: 'claude-code',
        label: 'Claude Code · Mac mini',
        status: 'offline',
      },
    ],
  },
]

export const ALL_RUNTIMES: DemoRuntimeOption[] = COMPUTER_GROUPS.flatMap((g) => g.runtimes)

export const MODEL_OPTIONS: DemoModelOption[] = [
  {
    id: 'claude-opus-4-6',
    name: 'Claude Opus 4.6',
    shortName: 'Opus 4.6',
    provider: 'Anthropic',
    description: 'Deep reasoning for architecture, audits, and complex multi-file edits',
    group: 'latest',
    hotkey: '1',
    supportsEffort: true,
    supportsFast: true,
    supportsUltrafast: false,
  },
  {
    id: 'claude-sonnet-4-6',
    name: 'Claude Sonnet 4.6',
    shortName: 'Sonnet 4.6',
    provider: 'Anthropic',
    description: 'Balanced speed and coding accuracy for everyday engineering tasks',
    group: 'latest',
    hotkey: '2',
    supportsEffort: true,
    supportsFast: true,
    supportsUltrafast: false,
  },
  {
    id: 'claude-haiku-4-5',
    name: 'Claude Haiku 4.5',
    shortName: 'Haiku 4.5',
    provider: 'Anthropic',
    description: 'Fast lightweight responses for quick checks and summaries',
    group: 'latest',
    hotkey: '3',
    supportsEffort: true,
    supportsFast: false,
    supportsUltrafast: false,
  },
  {
    id: 'gpt-5-4-codex',
    name: 'GPT-5.4 Codex',
    shortName: 'GPT-5.4',
    provider: 'OpenAI',
    description: 'High-throughput coding model with Fast and Ultrafast modes',
    group: 'latest',
    supportsEffort: true,
    supportsFast: true,
    supportsUltrafast: true,
  },
  {
    id: 'gpt-5-3-mini',
    name: 'GPT-5.3 Mini',
    shortName: 'GPT-5.3 Mini',
    provider: 'OpenAI',
    description: 'Rapid iteration for focused diffs and quick fixes',
    group: 'more',
    supportsEffort: true,
    supportsFast: true,
    supportsUltrafast: false,
  },
]

export const EFFORT_STOPS: { value: EffortLevel; label: string }[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'max', label: 'Max' },
]

export const CREDENTIAL_OPTIONS: DemoCredentialOption[] = [
  {
    id: 'cred-github',
    label: 'GitHub · ngertiin',
    scope: 'Personal',
    logoLight: '/github-light.svg',
    logoDark: '/github-dark.svg',
  },
  {
    id: 'cred-linear',
    label: 'Linear · Product',
    scope: 'Team',
    logoLight: '/linear.svg',
    logoDark: '/linear.svg',
  },
  {
    id: 'cred-slack',
    label: 'Slack · #releases',
    scope: 'Team',
    logoLight: '/slack.svg',
    logoDark: '/slack.svg',
  },
  {
    id: 'cred-aws',
    label: 'AWS · staging',
    scope: 'Team',
    logoLight: '/aws.svg',
    logoDark: '/aws-dark.svg',
  },
  {
    id: 'cred-sentry',
    label: 'Sentry · web-app',
    scope: 'Team',
    logoLight: '/sentry.svg',
    logoDark: '/sentry.svg',
    isNew: true,
  },
  {
    id: 'cred-gmail',
    label: 'Gmail · vito@ngertiin',
    scope: 'Personal',
    logoLight: '/gmail.svg',
    logoDark: '/gmail.svg',
  },
]

export const ACCESS_COMPUTERS: DemoAccessComputer[] = [
  {
    id: 'dev-mbp',
    label: 'MacBook Pro',
    sublabel: 'This computer · Online',
    online: true,
  },
  {
    id: 'dev-studio',
    label: 'Studio Box',
    sublabel: 'Team cloud · 8 vCPU',
    cloud: true,
    online: true,
    isNew: true,
  },
  {
    id: 'dev-staging',
    label: 'Staging Runner',
    sublabel: 'Shared by Nadia · Online',
    cloud: true,
    online: true,
  },
]

export const LOCAL_SESSIONS: DemoLocalSession[] = [
  {
    id: 'ls-1',
    source: 'claude-code',
    title: 'Refine workspace sidebar spacing',
    subtitle: 'ngertiin/apps/web',
    updatedAgo: '14m ago',
  },
  {
    id: 'ls-2',
    source: 'claude-code',
    title: 'Audit ACP session recovery logs',
    subtitle: 'ngertiin/apps/server',
    updatedAgo: '2h ago',
  },
  {
    id: 'ls-3',
    source: 'codex',
    title: 'Fix release readiness checklist export',
    subtitle: 'ngertiin/apps/web',
    updatedAgo: '38m ago',
  },
  {
    id: 'ls-4',
    source: 'codex',
    title: 'Add worktree checkout validation',
    subtitle: 'ngertiin/apps/runtime',
    updatedAgo: '1d ago',
  },
]

export const SLASH_COMMANDS: DemoSlashCommand[] = [
  {
    id: 'cmd-model',
    name: '/model',
    description: 'Open model, reasoning effort, and speed settings',
    ngertiin: true,
  },
  {
    id: 'cmd-plan',
    name: '/plan',
    description: 'Draft an implementation plan before editing files',
    hint: '[topic]',
  },
  {
    id: 'cmd-review',
    name: '/review',
    description: 'Review uncommitted changes against repo invariants',
  },
  {
    id: 'cmd-compact',
    name: '/compact',
    description: 'Summarize older turns to free context window',
    ngertiin: true,
  },
  {
    id: 'cmd-clear',
    name: '/clear',
    description: 'Reset the current draft and attachments',
    ngertiin: true,
  },
]

export const MENTION_OPTIONS: DemoMentionOption[] = [
  {
    id: 'm-nadia',
    kind: 'member',
    label: 'Nadia Putri',
    detail: 'nadia@ngertiin.dev',
  },
  {
    id: 'm-bima',
    kind: 'member',
    label: 'Bima Prakoso',
    detail: 'bima@ngertiin.dev',
  },
  {
    id: 'd-mbp',
    kind: 'device',
    label: 'MacBook Pro',
    detail: 'This computer',
  },
  {
    id: 'd-studio',
    kind: 'device',
    label: 'Studio Box',
    detail: 'Team cloud',
  },
  {
    id: 's-aria',
    kind: 'session',
    label: 'Aria',
    detail: 'Bot · Codex',
    provider: 'codex',
  },
  {
    id: 's-citra',
    kind: 'session',
    label: 'Citra Review',
    detail: 'Bot · Claude Code',
    provider: 'claude-code',
  },
  {
    id: 's-task',
    kind: 'session',
    label: 'Release readiness review',
    detail: 'Task · Active',
    provider: 'claude-code',
  },
]

export const BASE_REFS = [
  { value: 'HEAD', label: 'HEAD (current commit)' },
  { value: 'main', label: 'main' },
  { value: 'origin/main', label: 'origin/main' },
  { value: 'release/2.4', label: 'release/2.4' },
]

export const EXISTING_WORKTREES = [
  { path: '.worktrees/composer-redesign', branch: 'feat/composer-redesign' },
  { path: '.worktrees/sidebar-polish', branch: 'feat/sidebar-polish' },
  { path: '.worktrees/acp-reconnect', branch: 'fix/acp-reconnect' },
]

export const PROJECT_STARTERS = [
  'Fix a failing test',
  'Review my last PR',
  'Explain this repo',
  'Write a migration',
]

// Tiny crisp SVG data URI so image attachment thumbnails always render without external URLs
export const SAMPLE_PREVIEW_IMAGE = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">
    <rect width="96" height="96" fill="#232830"/>
    <rect x="10" y="14" width="76" height="10" rx="4" fill="#354050"/>
    <rect x="10" y="32" width="48" height="8" rx="3" fill="#4f74a8"/>
    <rect x="10" y="46" width="68" height="28" rx="6" fill="#2c333f" stroke="#445063" stroke-width="1.5"/>
    <circle cx="70" cy="60" r="5" fill="#7fc0ff"/>
  </svg>`,
)}`

export const SAMPLE_ATTACHMENTS: DemoAttachment[] = [
  {
    id: 'att-img',
    name: 'composer-audit.png',
    kind: 'image',
    ext: 'PNG',
    thumbUrl: SAMPLE_PREVIEW_IMAGE,
    path: '/Users/vito/Desktop/composer-audit.png',
  },
  {
    id: 'att-file',
    name: 'bot-composer.css',
    kind: 'file',
    ext: 'CSS',
    path: 'apps/web/src/styles/bot-composer.css',
  },
  {
    id: 'att-folder',
    name: 'design-tokens',
    kind: 'folder',
    ext: 'FOLDER',
    path: 'packages/design-tokens',
  },
]

export const CONTEXT_META: Record<
  ComposerContextId,
  {
    label: string
    placeholder: string
    suggestion: string
    hero: boolean
    showProjectCheckout: boolean
    showAuthMode: boolean
    showCredentials: boolean
    showComputers: boolean
    showBotToolsAction: boolean
    showModel: boolean
    showRuntime: boolean
    readOnlyCopy: string
    hasSlackThread: boolean
  }
> = {
  task: {
    label: 'Task',
    placeholder: 'Ask a follow-up…',
    suggestion: 'Verify both light and dark border contrast in the browser',
    hero: false,
    showProjectCheckout: false,
    showAuthMode: true,
    showCredentials: true,
    showComputers: true,
    showBotToolsAction: false,
    showModel: true,
    showRuntime: true,
    readOnlyCopy: 'This task is linked to a Slack thread and is view-only here.',
    hasSlackThread: true,
  },
  bot: {
    label: 'Bot Chat',
    placeholder: 'Message Aria…',
    suggestion: 'Prepare the release notes draft for #releases',
    hero: false,
    showProjectCheckout: false,
    showAuthMode: true,
    showCredentials: true,
    showComputers: true,
    showBotToolsAction: true,
    showModel: true,
    showRuntime: true,
    readOnlyCopy: "Only Aria's owner can message in this direct Bot chat.",
    hasSlackThread: false,
  },
  group: {
    label: 'Group Chat',
    placeholder: 'Message Release Ops… (type @ to pick who answers)',
    suggestion: '@Aria check the staging build status before 5pm',
    hero: false,
    showProjectCheckout: false,
    showAuthMode: false,
    showCredentials: false,
    showComputers: false,
    showBotToolsAction: false,
    showModel: false,
    showRuntime: false,
    readOnlyCopy: 'You can read Release Ops, but only group members can post.',
    hasSlackThread: false,
  },
  project: {
    label: 'Project',
    placeholder: 'Describe a task in ngertiin…',
    suggestion: 'Redesign the input composer with softer borders across dark and light mode',
    hero: true,
    showProjectCheckout: true,
    showAuthMode: true,
    showCredentials: true,
    showComputers: true,
    showBotToolsAction: false,
    showModel: true,
    showRuntime: true,
    readOnlyCopy: 'This project workspace is archived and read-only.',
    hasSlackThread: false,
  },
}
