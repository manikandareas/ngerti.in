import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { agentConversations } from '../db/shared'
import { projectWorkspaces } from './workspace-store'
import type { AgentConversation } from '../db/shared'

import {
  context,
  eligibleForAutomaticCleanup,
  previewWorkspaceRetention,
} from './retention-inspection'
import { changeWorkspaceRetention } from './retention-change'

/** Existing hourly sweep; opt-in settled tasks only, bounded per pass. */
export async function cleanupRetainedWorkspaces(now = new Date()) {
  const candidates = await agentConversations()
    .aggregate<AgentConversation>([
      {
        $match: {
          'workspace.workspaceId': { $exists: true },
          'projectOrganization.settledAt': { $lt: new Date(now.getTime() - 86_400_000) },
          lastActiveAt: { $lt: new Date(now.getTime() - 86_400_000) },
          avatar: { $exists: false },
        },
      },
      {
        $lookup: {
          from: 'agent_projects',
          localField: 'workspace.projectId',
          foreignField: '_id',
          as: 'retentionProject',
        },
      },
      { $unwind: '$retentionProject' },
      {
        $match: {
          'retentionProject.settings.cleanupDays': { $gt: 0 },
          'retentionProject.unregisteredAt': null,
          $expr: {
            $and: [
              { $eq: ['$teamId', '$retentionProject.teamId'] },
              { $eq: ['$userId', '$retentionProject.ownerId'] },
              {
                $lt: [
                  '$projectOrganization.settledAt',
                  {
                    $subtract: [
                      now,
                      { $multiply: ['$retentionProject.settings.cleanupDays', 86_400_000] },
                    ],
                  },
                ],
              },
              {
                $lt: [
                  '$lastActiveAt',
                  {
                    $subtract: [
                      now,
                      { $multiply: ['$retentionProject.settings.cleanupDays', 86_400_000] },
                    ],
                  },
                ],
              },
            ],
          },
        },
      },
      {
        $lookup: {
          from: 'agent_project_workspaces',
          localField: 'workspace.workspaceId',
          foreignField: '_id',
          as: 'retentionWorkspace',
        },
      },
      { $unwind: '$retentionWorkspace' },
      {
        $match: {
          'retentionWorkspace.cleanupExcluded': { $ne: true },
          'retentionWorkspace.managed': true,
          'retentionWorkspace.state': 'ready',
          'retentionWorkspace.retention': { $exists: false },
          $expr: {
            $and: [
              { $eq: ['$teamId', '$retentionWorkspace.teamId'] },
              { $eq: ['$userId', '$retentionWorkspace.ownerId'] },
              { $eq: ['$workspace.projectId', '$retentionWorkspace.projectId'] },
            ],
          },
        },
      },
      { $sort: { 'retentionWorkspace.retentionCheckedAt': 1, 'projectOrganization.settledAt': 1 } },
      { $limit: 50 },
      { $unset: ['retentionWorkspace', 'retentionProject'] },
    ])
    .toArray()

  for (const task of candidates) {
    if (!task.teamId) continue
    const scope = { teamId: task.teamId, ownerId: task.userId }

    try {
      const ctx = await context(scope, task.sessionId)

      if (
        ctx.workspace.retention ||
        ctx.workspace.cleanupExcluded ||
        ctx.project.unregisteredAt ||
        !eligibleForAutomaticCleanup(task, ctx.project.settings.cleanupDays, now)
      )
        continue
      await projectWorkspaces().updateOne(
        { _id: ctx.workspace._id, ...scope },
        { $set: { retentionCheckedAt: now } },
      )
      const preview = await previewWorkspaceRetention(scope, task.sessionId)

      if (preview.eligible)
        await changeWorkspaceRetention(
          scope,
          task.sessionId,
          { action: 'remove', preview: preview.preview! },
          true,
        )
    } catch (error) {
      if (!(error instanceof AppError)) logError('agent.project_retention.failed', error)
    }
  }
}

export {
  retentionInput,
  workspaceRetention,
  previewWorkspaceRetention,
} from './retention-inspection'
export { changeWorkspaceRetention } from './retention-change'
