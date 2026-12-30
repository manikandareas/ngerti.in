import { AppError } from '@/lib/errors'
import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/conversation-chat-route'
import { liveAttachment } from '../db/shared'
import { sameRuntimeUrl } from '../devices/local-runtime/address'
import type { AgentConversation } from '../db/shared'

/** Only called with the task run and checkout leases, after validating the preview. */
export async function releaseCheckout(task: AgentConversation, path: string) {
  const attachment = liveAttachment(task)

  if (!attachment) return
  const busy = new AppError(
    409,
    'project_retention_busy',
    'The runtime could not release this worktree. Wait for the task to finish and preview again.',
  )

  if (!task.teamId || task.workspace?.path !== path) throw busy
  let client: OpenAbAcpClient | undefined

  try {
    const { endpoint } = await resolveConversationChatRuntime(task.teamId, task, {
      purpose: 'control',
    })

    if (!endpoint || !sameRuntimeUrl(endpoint.url, attachment.runtimeUrl)) throw busy
    client = await OpenAbAcpClient.connect({
      ...endpoint,
      connectTimeoutMs: 3_000,
      callTimeoutMs: 5_000,
    })
    await client.initialize()
    const result = await client.releaseCheckout(attachment.openabSessionId, path)

    if (result.released !== true) throw busy
  } catch {
    throw busy
  } finally {
    client?.close()
  }
}
