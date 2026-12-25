import { config } from '@/config'
import { prepareProviderTurnDispatch } from '@/lib/agent/providers'
import { previewMcpBaseUrl } from '@/lib/claude-code-preview/credentials-mcp'

import type { TriggerRunParams } from './trigger-run-params'
import type { AgentRun } from './types'
import type { ConversationChatRuntime } from '@/lib/claude-code-preview/agent-chat-runtime'

// Only an authored post in a single private DM is interactive. An introduction
// or background wake cannot use this path in place of a scheduled grant.
function privatePost(params: TriggerRunParams, actorId: string) {
  return Boolean(
    params.privateChat &&
    params.channelWoken &&
    params.channelIds?.length === 1 &&
    params.channelInput?.ownerPostIds.length &&
    !params.channelInput.introductionChannelId &&
    !params.channelActors?.some((id) => id !== actorId),
  )
}

export function managedOrigin(actorId: string, trigger?: TriggerRunParams) {
  const interactive = !trigger || privatePost(trigger, actorId)

  return {
    background: !interactive,
    triggerId: trigger?.trigger?.id,
    channelId: interactive ? trigger?.channelIds?.[0] : undefined,
    messageId: trigger?.messages.at(-1)?.id,
    directTask: !trigger,
  }
}

export async function prepareSessionProvider(input: {
  run: AgentRun
  actorId: string
  teamId?: string
  connectionId?: string
  chatRuntime: ConversationChatRuntime
  trigger?: TriggerRunParams
}) {
  const { run, actorId, teamId, connectionId, chatRuntime, trigger } = input

  if (!teamId || !connectionId) return
  const { endpoint, authorization } = chatRuntime

  return prepareProviderTurnDispatch({
    actorId,
    participants: authorization?.actors,
    proxyModels: authorization?.proxyModels,
    teamId,
    connectionId,
    runId: run.streamId,
    managedTurn: {
      sessionId: run.sessionId,
      runtimeId: chatRuntime.runtimeId,
      controller: run.abortController,
      ...managedOrigin(actorId, trigger),
    },
    // A runtime on another host gets the public backend, as for MCP and skills.
    backendBaseUrl:
      previewMcpBaseUrl(endpoint.external, endpoint.backendUrl) ?? config.auth.publicBaseUrl,
    harness: endpoint.provider ?? 'claude-code',
  })
}
