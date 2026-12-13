import { randomUUID } from 'node:crypto'
import { parseLocalRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { controlRegistry } from './agent-chat-registry'
import { reportedLocalAgent } from './local-runtime-catalog'
import { OpenAbConnectError } from './openab-acp-connect'
import { ACCOUNT_KEY, quotaCredentialNote } from './runtime-quota-shape'
import { resolveTeamRuntimeEndpoints } from './runtime-registry'
import type { RuntimeInstance } from './runtime-instances'

import { RUNTIME_QUOTA_PROBE } from './quota-program'

/** The generic runtime job that runs a Node program on the agent. */
const PROBE_JOB = 'panel'
const PROBE_TIMEOUT_MS = 25_000
/** Catches a runtime that stops answering; the runtime enforces its own timeout. */
const PROBE_CALL_GRACE_MS = 5_000
const PROBE_MAX_STDOUT_BYTES = 256 * 1024

/** The line the probe prints its result on. A test pins it to the program. */
export const RUNTIME_QUOTA_SENTINEL = '__NGERTIIN_QUOTA__'

const UNREADABLE = 'The agent reported unreadable usage'
const MAX_REASON_CHARS = 500

/** What the probe reports back: the provider's own usage body, or why it could
 *  not ask. `asked` marks a failure the provider itself answered, which is the
 *  only kind worth holding on to — the rest cost nothing to ask again. */
export type RuntimeQuotaReading =
  | { usage?: unknown; plan?: string; readAt?: string; accountKey?: string }
  | { error: string; asked?: boolean; offline?: true }

export function parseQuotaReading(stdout: string): RuntimeQuotaReading {
  const index = stdout.lastIndexOf(RUNTIME_QUOTA_SENTINEL)

  if (index === -1) return { error: 'The agent reported no usage' }
  const line = stdout.slice(index + RUNTIME_QUOTA_SENTINEL.length).split('\n', 1)[0] ?? ''
  let json: unknown

  try {
    json = JSON.parse(line)
  } catch {
    return { error: UNREADABLE }
  }
  if (!json || typeof json !== 'object') return { error: UNREADABLE }
  const value = json as {
    error?: unknown
    asked?: unknown
    usage?: unknown
    plan?: unknown
    accountKey?: unknown
  }

  // The agent's own reason comes first: a reading that carries one is never a
  // usage body, and both keys are optional, so no schema can tell them apart by
  // shape alone.
  if (typeof value.error === 'string' && value.error)
    return {
      error: value.error.slice(0, MAX_REASON_CHARS),
      ...(value.asked === true ? { asked: true } : {}),
    }
  if (!('usage' in value)) return { error: UNREADABLE }

  return {
    usage: value.usage,
    ...(typeof value.plan === 'string' && value.plan ? { plan: value.plan } : {}),
    ...(typeof value.accountKey === 'string' && ACCOUNT_KEY.test(value.accountKey)
      ? { accountKey: value.accountKey }
      : {}),
  }
}

/**
 * A runtime that joined as a device reports its agent's account with its presence, read
 * with the agent's own environment, as a local runtime does; nothing is run on it to ask.
 */
export async function reportedQuota(
  tunnelUrl: string,
  getPresence = (userId: string, deviceId: string) => runtimePresenceStore().get(userId, deviceId),
): Promise<RuntimeQuotaReading> {
  const ref = parseLocalRuntimeUrl(tunnelUrl)
  const agent =
    ref && reportedLocalAgent((await getPresence(ref.userId, ref.deviceId))?.status, ref)

  if (!agent) return { error: 'Agent is offline', offline: true }
  if (agent.cli.loggedIn === false) return { error: 'Sign in required', asked: true }
  const note = quotaCredentialNote(agent.cli)

  if (note) return { error: note }
  if (agent.usage === undefined) return { error: 'The agent has not reported usage yet' }

  return {
    usage: agent.usage,
    ...(agent.usageAt ? { readAt: agent.usageAt } : {}),
    ...(agent.accountKey ? { accountKey: agent.accountKey } : {}),
  }
}

/** Asks the agent that holds the credential; the same path for self-hosted and
 *  Ngertiin-hosted agents, because they are the same runtime. */
export async function probeRuntimeQuota(
  teamId: string,
  instance: RuntimeInstance,
): Promise<RuntimeQuotaReading> {
  const endpoints = await resolveTeamRuntimeEndpoints(teamId, instance.provider, 'control')
  const endpoint = endpoints.find((candidate) => candidate.runtimeId === instance.id)

  if (!endpoint) return { error: 'Agent is offline', offline: true }
  if (endpoint.tunnelUrl) return reportedQuota(endpoint.tunnelUrl)
  // A host that did not take the connection, as while it restarts, is offline too.
  const client = await controlRegistry.acquire(teamId, endpoint).catch((error: unknown) => {
    if (error instanceof OpenAbConnectError) return undefined
    throw error
  })

  if (!client) return { error: 'Agent is offline', offline: true }

  if (!controlRegistry.runtimeJobs(teamId, endpoint).includes(PROBE_JOB))
    return { error: 'This runtime runs an image that cannot report usage' }
  const raw = await client.runJob(
    {
      jobId: randomUUID(),
      job: PROBE_JOB,
      stdin: JSON.stringify({
        runner: RUNTIME_QUOTA_PROBE,
        script: '',
        params: { provider: instance.provider },
      }),
      env: {},
      timeoutMs: PROBE_TIMEOUT_MS,
      maxStdoutBytes: PROBE_MAX_STDOUT_BYTES,
    },
    PROBE_TIMEOUT_MS + PROBE_CALL_GRACE_MS,
  )

  if (raw.timedOut === true) return { error: 'The agent did not answer in time' }

  return parseQuotaReading(typeof raw.stdout === 'string' ? raw.stdout : '')
}

export { RUNTIME_QUOTA_PROBE } from './quota-program'
