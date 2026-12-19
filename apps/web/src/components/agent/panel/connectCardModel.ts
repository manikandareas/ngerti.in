import { t } from '../../../i18n/index.ts'

import { parseDecisionQuestions } from './decisionFormModel.ts'
import { parseSecretFields, SECRET_NAME } from './secretCardModel.ts'

import type { DecisionQuestion } from './decisionFormModel.ts'
import type { SecretField } from './secretCardModel.ts'
import type { AgentCredentialOptions, AgentCredentialSelection } from '../../../api'
import type { PersonalCredentialProvider, TeamRole } from '../../../types'
import type { AddIntegrationKey } from '../../../views/addIntegrationCatalog'

// The connectors an integration `request_user_decision` may list in `providers`,
// each with the field of the conversation's credential selection its bindings land in.
export const CONNECT_SELECTION_KEY = {
  github: 'githubInstallationIds',
  gitlab: 'gitlabBindingIds',
  linear: 'linearWorkspaceIds',
  jira: 'jiraSiteIds',
  asana: 'asanaAccountIds',
  sentry: 'sentryAccountIds',
  posthog: 'posthogIntegrationIds',
  plaud: 'plaudAccountIds',
  grafana: 'grafanaInstanceIds',
  sonarqube: 'sonarqubeIntegrationIds',
  notion: 'notionIntegrationIds',
  upstash: 'upstashAccountIds',
  resend: 'resendIntegrationIds',
  trello: 'trelloIntegrationIds',
  cloudflare: 'cloudflareAccountIds',
  instabox: 'instaboxAccountIds',
  betterstack: 'betterStackIntegrationIds',
  'uptime-kuma': 'uptimeKumaInstanceIds',
  tailscale: 'tailscaleClientIds',
  zeabur: 'zeaburIds',
  vanta: 'vantaIntegrationIds',
  secureframe: 'secureframeIntegrationIds',
  aws: 'awsRoleIds',
  gcp: 'gcpServiceAccountIds',
  azure: 'azureAccountIds',
  linode: 'linodeAccountIds',
  hetzner: 'hetznerAccountIds',
  tencent: 'tencentAccountIds',
  aliyun: 'aliyunAccountIds',
  volcengine: 'volcengineAccountIds',
  huawei: 'huaweiAccountIds',
  'onprem-k8s': 'onpremClusterIds',
} as const satisfies Partial<Record<AddIntegrationKey, keyof AgentCredentialSelection>>

export type ConnectProvider = keyof typeof CONNECT_SELECTION_KEY
export type CardProvider = ConnectProvider | PersonalCredentialProvider

// Card-local progress; `connected`, `available` and `choose` come from the live
// selection. `available`: exactly one bound credential, so one click selects it.
// `choose`: several, so the user picks the one they mean in the credential picker.
export type ConnectPhase = 'idle' | 'connecting' | 'cancelled' | 'error'
export type ConnectRowStatus = 'connected' | 'available' | 'choose' | ConnectPhase

/**
 * An integration `request_user_decision` and its Connect card: `providers` asks
 * for any access of a kind, `credentials` for the member's own credential only
 * (`personal`). One that names both is no card: what answers it is unclear.
 */
export function parseConnectRequest(
  value: unknown,
): { providers: CardProvider[]; reason: string; personal: boolean } | null {
  if (!value || typeof value !== 'object') return null
  const { category, providers, credentials, question } = value as {
    category?: unknown
    providers?: unknown
    credentials?: unknown
    question?: unknown
  }

  if (category !== 'integration') return null
  const reason = typeof question === 'string' ? question : ''

  if (credentials !== undefined) {
    if (providers !== undefined || !Array.isArray(credentials)) return null
    const own = [
      ...new Set(
        credentials.flatMap((ref: { provider?: unknown; id?: unknown }) =>
          ref?.provider === 'personal' &&
          typeof ref.id === 'string' &&
          ['github', 'linear', 'gmail', 'google-drive', 'google-calendar'].includes(ref.id)
            ? [ref.id as PersonalCredentialProvider]
            : [],
        ),
      ),
    ]

    return own.length > 0 ? { providers: own, reason, personal: true } : null
  }
  if (!Array.isArray(providers)) return null
  const known = [
    ...new Set(
      providers.filter(
        (p): p is ConnectProvider =>
          typeof p === 'string' && Object.hasOwn(CONNECT_SELECTION_KEY, p),
      ),
    ),
  ]

  return known.length > 0 ? { providers: known, reason, personal: false } : null
}

/**
 * A credential `request_user_decision` that names a `secretName`: its secure
 * input card. With `fields` and a `site` it asks for a website form's details
 * together; fields it cannot read leave the one masked input for `secretName`.
 */
export function parseSecretRequest(
  value: unknown,
): { name: string; reason: string; fields?: SecretField[]; site?: string } | null {
  if (!value || typeof value !== 'object') return null
  const { category, secretName, question, fields, site } = value as {
    category?: unknown
    secretName?: unknown
    question?: unknown
    fields?: unknown
    site?: unknown
  }

  if (category !== 'credential' || typeof secretName !== 'string') return null
  if (!SECRET_NAME.test(secretName)) return null

  return {
    name: secretName,
    reason: typeof question === 'string' ? question : '',
    ...parseSecretFields(fields, site),
  }
}

/** The reply a secret card sends once its value is saved, before the file's path. */
export function secretSavedReply(name: string): string {
  return `🔒 ${name} saved to `
}

/**
 * The reply a card with several fields sends: it opens as a single secret's
 * does, so every client reads it as saved, then names one file per field.
 */
export function secretFieldsSavedReply(
  name: string,
  saved: readonly { name: string; path: string }[],
): string {
  return [
    `${secretSavedReply(name)}these files, one per field:`,
    ...saved.map((field) => `${field.name}: ${field.path}`),
  ].join('\n')
}

/** Any other `request_user_decision`: its question card, with the options as replies. */
export function parseChoiceRequest(value: unknown): {
  category: string
  question: string
  body?: string
  options: string[]
  multiSelect?: boolean
  questions?: DecisionQuestion[]
} | null {
  if (
    !value ||
    typeof value !== 'object' ||
    parseConnectRequest(value) ||
    parseSecretRequest(value)
  )
    return null
  const { category, question, body, options, multiSelect, questions } = value as {
    category?: unknown
    question?: unknown
    body?: unknown
    options?: unknown
    multiSelect?: unknown
    questions?: unknown
  }
  const parsedQuestions = parseDecisionQuestions(questions)

  if (typeof question !== 'string' || !question.trim()) return null

  return {
    category: typeof category === 'string' ? category : '',
    question: question.trim(),
    ...(typeof body === 'string' && body.trim() ? { body: body.trim() } : {}),
    options: Array.isArray(options)
      ? options.filter((o): o is string => typeof o === 'string' && o.trim() !== '')
      : [],
    ...(multiSelect === true ? { multiSelect: true } : {}),
    ...(parsedQuestions ? { questions: parsedQuestions } : {}),
  }
}

export function connectRowStatus(
  provider: ConnectProvider,
  phase: ConnectPhase,
  selected: AgentCredentialSelection,
  available: AgentCredentialSelection,
): ConnectRowStatus {
  const key = CONNECT_SELECTION_KEY[provider]
  const bound = new Set(available[key])

  if (selected[key].some((id) => bound.has(id))) return 'connected'
  if (phase !== 'idle') return phase
  if (bound.size === 1) return 'available'

  return bound.size > 1 ? 'choose' : 'idle'
}

export function connectBlock(
  provider: CardProvider,
  role?: TeamRole,
): { label: string } | undefined {
  if (role === 'VIEWER' || (provider === 'instabox' && role && role !== 'ADMINISTRATOR')) {
    return { label: t('Ask a team admin to connect it') }
  }

  return undefined
}

export function composioChoice(
  provider: CardProvider,
  personal: boolean,
  selected: AgentCredentialSelection,
  connections: AgentCredentialOptions['composioConnections'],
): { status: ConnectRowStatus; id?: string } {
  const toolkit =
    provider === 'google-drive' || provider === 'google-calendar'
      ? provider.replace('-', '')
      : provider
  const matches = (connections ?? []).filter(
    (row) => !row.direct && row.toolkit === toolkit && (!personal || row.scope === 'personal'),
  )

  if (matches.some((row) => selected.composioConnectionIds?.includes(row.id))) {
    return { status: 'connected' }
  }
  if (matches.length === 1) return { status: 'available', id: matches[0].id }

  return { status: matches.length ? 'choose' : 'idle' }
}

/** Ids of `provider` present in `after` but not in `before`: what a bind just added. */
export function newConnectIds(
  provider: ConnectProvider,
  before: AgentCredentialSelection,
  after: AgentCredentialSelection,
): string[] {
  const key = CONNECT_SELECTION_KEY[provider]
  const known = new Set(before[key])

  return after[key].filter((id) => !known.has(id))
}

export function withConnectIds(
  selection: AgentCredentialSelection,
  provider: ConnectProvider,
  ids: readonly string[],
): AgentCredentialSelection {
  const key = CONNECT_SELECTION_KEY[provider]

  return { ...selection, [key]: [...new Set([...selection[key], ...ids])] }
}

/** The open request a decision's tool result names as `requestId`, also inside a text result. */
export function decisionRequestId(output: unknown): string | undefined {
  const text = typeof output === 'string' ? output : JSON.stringify(output ?? null)

  return /\\?"requestId\\?"\s*:\s*\\?"([^"\\]+)/.exec(text)?.[1]
}
