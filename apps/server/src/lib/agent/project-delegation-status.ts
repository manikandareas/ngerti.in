import { agentConversations } from './db'

export async function markProjectDelegationAccepted(
  userId: string,
  teamId: string,
  sessionId: string,
  status: 'started' | 'queued',
) {
  await agentConversations().updateOne(
    {
      sessionId,
      userId,
      teamId,
      'delegation.pendingPrompt': { $exists: true },
    },
    {
      $unset: { 'delegation.pendingPrompt': '' },
      $set: { 'delegation.dispatchAcceptedAt': new Date(), 'delegation.dispatchStatus': status },
    },
  )
}
