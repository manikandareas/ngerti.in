import { LOCAL_AGENT_PROVIDERS } from './agent-cli.ts'

import type { AgentCliStatus, LocalAgentProvider } from './agent-cli.ts'
import type { Agent, LocalAgentState } from './controller-types.ts'
import type { LocalRuntimeTunnelStatus } from './tunnel-protocol.ts'

export function quotaAccount(cli: AgentCliStatus | null): string | undefined {
  if (
    !cli?.installed ||
    cli.loggedIn !== true ||
    cli.apiKey ||
    cli.customProvider ||
    cli.credentialExpiresAt
  )
    return

  return cli.accountKey ?? cli.account ?? ''
}

export function updateAgentCli(agent: Agent, cli: AgentCliStatus | null): void {
  if (quotaAccount(agent.cli) !== quotaAccount(cli)) {
    agent.usage = undefined
    agent.usageAt = undefined
  }
  agent.cli = cli
}

export function reportedCredential(cli: AgentCliStatus | null | undefined): {
  apiKey?: true
  customProvider?: true
  credentialExpiresAt?: string
} {
  if (!cli?.installed || cli.loggedIn !== true) return {}
  if (cli.customProvider) return { customProvider: true }
  if (cli.apiKey) return { apiKey: true }

  return cli.credentialExpiresAt ? { credentialExpiresAt: cli.credentialExpiresAt } : {}
}

/** What the backend should see: only the agents running right now. */
export function tunnelStatusOf(
  running: Record<LocalAgentProvider, Agent>,
  backendUrl: string,
): LocalRuntimeTunnelStatus {
  const agents: LocalRuntimeTunnelStatus['agents'] = {}

  for (const provider of LOCAL_AGENT_PROVIDERS) {
    const agent = running[provider]

    if (!agent.runtime || !agent.cli?.installed) continue
    agents[provider] = {
      cli: {
        installed: true,
        loggedIn: agent.cli.loggedIn,
        ...(agent.cli.proxyModels ? { proxyModels: agent.cli.proxyModels } : {}),
        ...reportedCredential(agent.cli),
      },
      ...(agent.usage !== undefined && agent.usageAt && quotaAccount(agent.cli) !== undefined
        ? { usage: agent.usage, usageAt: agent.usageAt }
        : {}),
      ...(agent.cli.accountKey && quotaAccount(agent.cli) !== undefined
        ? { accountKey: agent.cli.accountKey }
        : {}),
      ...(agent.cli.version ? { version: `${provider} ${agent.cli.version}` } : {}),
      ...(agent.models ? { models: agent.models } : {}),
    }
  }

  // A Box's host is the `ngertiin` CLI (`ngertiin agent` sets it); the backend offers its update.
  const cliVersion = process.env.NGERTIIN_CLI_VERSION

  return { agents, backendUrl, ...(cliVersion ? { cliVersion } : {}) }
}

export function agentStatesOf(
  agents: Record<LocalAgentProvider, Agent>,
  context: {
    available: (provider: LocalAgentProvider) => boolean
    online: boolean
    superseded: boolean
  },
): Record<LocalAgentProvider, LocalAgentState> {
  const entries = LOCAL_AGENT_PROVIDERS.map((provider): [LocalAgentProvider, LocalAgentState] => {
    const agent = agents[provider]
    const error = context.superseded
      ? 'Another Ngertiin app on this computer took over the local runtime.'
      : agent.error

    return [
      provider,
      {
        available: context.available(provider),
        online: context.online && agent.runtime !== null,
        ...(error ? { error } : {}),
        cli: agent.cli,
      },
    ]
  })

  return Object.fromEntries(entries) as Record<LocalAgentProvider, LocalAgentState>
}
