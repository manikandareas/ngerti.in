import { agentConversations, agentMessages } from '../db/shared'
import { codeLaunchReceipts } from './code-launch'
import type { ProjectScope } from './host'
import { groups } from './attempt-selection'

/** Admission is permanent even when the accepted turn fails. Never show an
 * interrupted draft as a completed answer or expose private diagnostics. */
export function attemptReply(parts: readonly unknown[]) {
  const text: string[] = []

  for (const raw of parts) {
    const part = raw as { type?: string; text?: unknown; phase?: string; reason?: string } | null

    if (part?.type === 'turn-interrupted')
      return { outcome: part.reason === 'cancelled' ? ('stopped' as const) : ('failed' as const) }
    if (part?.type === 'text' && typeof part.text === 'string' && part.phase !== 'commentary')
      text.push(part.text)
  }

  return { outcome: 'completed' as const, result: text.join('\n').slice(0, 2400) }
}

export async function listAttemptGroups(
  scope: ProjectScope,
  projectId: string,
  id?: string,
  sessionId?: string,
) {
  const found = await groups()
    .find({
      ...scope,
      projectId,
      ...(id ? { _id: id } : {}),
      ...(sessionId ? { 'children.sessionId': sessionId } : {}),
    })
    .sort({ createdAt: -1 })
    .limit(id || sessionId ? 1 : 12)
    .toArray()

  if (!found.length) return []
  const ids = found.flatMap((group) => group.children.map((row) => row.sessionId))
  const [receipts, tasks] = await Promise.all([
    codeLaunchReceipts(scope.ownerId, scope.teamId, ids),
    agentConversations()
      .find(
        { userId: scope.ownerId, teamId: scope.teamId, sessionId: { $in: ids } },
        {
          projection: {
            sessionId: 1,
            workspace: 1,
            messageCount: 1,
            runtimeId: 1,
            archivedAt: 1,
            providerConnectionId: 1,
            projectRecoveryId: 1,
          },
        },
      )
      .toArray(),
  ])

  return Promise.all(
    found.map(async (group) => ({
      id: group._id,
      createdAt: group.createdAt.toISOString(),
      prompt: group.prompt.slice(0, 300),
      bases: group.bases,
      children: await Promise.all(
        group.children.map(async (child) => {
          const task = tasks.find((row) => row.sessionId === child.sessionId)
          const receipt = receipts.find((row) => row.sessionId === child.sessionId)
          const busy = child.preparing && Date.now() - child.preparing.getTime() < 300_000
          const blocked =
            !!task &&
            (!!task.archivedAt ||
              task.workspace?.projectId !== projectId ||
              task.runtimeId !== child.runtimeId ||
              !!task.projectRecoveryId ||
              task.workspace?.state === 'cancelled')
          const state = blocked
            ? 'unavailable'
            : (receipt?.accepted ??
              (receipt?.dispatch
                ? 'unconfirmed'
                : busy
                  ? 'preparing'
                  : child.error || task?.workspace?.state === 'failed'
                    ? 'failed'
                    : task?.workspace?.state === 'preparing'
                      ? 'preparing'
                      : 'ready'))
          const last =
            task && id && !blocked
              ? await agentMessages().findOne(
                  {
                    userId: scope.ownerId,
                    sessionId: child.sessionId,
                    role: 'assistant',
                    excludedFromContext: { $ne: true },
                  },
                  { sort: { index: -1 }, projection: { parts: 1 } },
                )
              : null

          return {
            sessionId: child.sessionId,
            model: child.initialSessionConfig.model,
            agentRuntime: child.agentRuntime,
            runtimeId: child.runtimeId,
            providerConnectionId: child.providerConnectionId,
            settings: child.initialSessionConfig,
            state,
            exists: !!task && !blocked,
            checkout: !blocked ? task?.workspace?.path : undefined,
            ...(last && attemptReply(last.parts)),
            retryable: !blocked && !busy && !receipt?.accepted && !receipt?.dispatch,
            error: child.error,
          }
        }),
      ),
    })),
  )
}
