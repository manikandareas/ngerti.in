import { AppError } from '@/lib/errors'
import { agentConversations } from './db/shared'
import { resolveProjectComputer } from './projects/host'
import { listProjects } from './projects/store'
import { projectWorkspaces } from './projects/workspaces'
import { assertWorkTarget, reconcileWorkLink, workLinks, workOrigin } from './work-links'
import { authorizeThreadActor } from './thread-bridge'
import type { ThreadActor } from './thread-bridge'
import type { AgentConversation } from './db/shared'
import { readState } from './work-read-state'
import { resolveWorkChat } from './work-chat'

import type { WorkLink } from './work-binding'

export async function lookupWork(
  actor: ThreadActor,
  query: { projectId?: string; threadId?: string; query?: string; requestId?: string },
) {
  const source = await authorizeThreadActor(actor)
  const { teamId, userId } = actor
  const explicit = query.threadId
    ? await agentConversations().findOne({
        sessionId: query.threadId,
        teamId,
        userId,
        avatar: { $exists: false },
        kind: { $ne: 'channel' },
      })
    : null

  if (query.threadId && !explicit) throw new Error('Private or unavailable. Ask which Task to use.')
  const origin = await workOrigin(actor, source, explicit ?? source)
  const relation = { teamId, userId, sourceId: source.sessionId, originId: origin.originId }
  // Resolve the latest action per Task before limiting. A long revision history
  // on one Task must not hide its siblings or make a stale result look current.
  const links = await workLinks()
    .aggregate<WorkLink>([
      {
        $match: {
          ...relation,
          ...(query.requestId ? { requestId: query.requestId } : {}),
          ...(explicit ? { targetId: explicit.sessionId } : {}),
        },
      },
      { $sort: { targetId: 1, createdAt: -1, _id: -1 } },
      {
        $group: {
          _id: '$targetId',
          link: { $first: '$$ROOT' },
          questions: { $push: '$questionIds' },
        },
      },
      {
        $replaceWith: {
          $mergeObjects: [
            '$link',
            {
              questionIds: {
                $reduce: {
                  input: '$questions',
                  initialValue: [],
                  in: { $setUnion: ['$$value', '$$this'] },
                },
              },
            },
          ],
        },
      },
      { $sort: { createdAt: -1, _id: -1 } },
      { $limit: 300 },
    ])
    .toArray()
  const scope = { ownerId: userId, teamId }
  const registered = origin.shared
    ? []
    : (await listProjects(scope)).filter(
        (project) => !project.archivedAt && !project.unregisteredAt,
      )
  const computers = new Map(registered.map((row) => [row.computer.deviceId, row.computer]))
  const grants = new Set(
    await Promise.all(
      [...computers.values()].map(async (computer) => {
        try {
          await resolveProjectComputer(scope, computer.deviceId, computer.ownerId)

          return computer.deviceId
        } catch (error) {
          if (error instanceof AppError && [403, 404, 409].includes(error.status)) return
          throw error
        }
      }),
    ),
  )
  const projects = registered.filter((project) => grants.has(project.computer.deviceId))

  if (explicit) await assertWorkTarget(actor, explicit)
  if (query.projectId && !projects.some((project) => project.id === query.projectId))
    throw new Error('Private or unavailable. Select a registered Project.')
  const needle = query.query?.trim().toLowerCase()
  const identifiers = links.map((link) => link.targetId)
  const owned = explicit
    ? [explicit]
    : await agentConversations()
        .find(
          {
            teamId,
            userId,
            avatar: { $exists: false },
            archivedAt: { $exists: false },
            chiefPrivate: { $ne: true },
            kind: { $ne: 'channel' },
            sessionId:
              query.requestId || origin.shared ? { $in: identifiers } : { $ne: actor.sessionId },
            ...(query.projectId ? { 'workspace.projectId': query.projectId } : {}),
          },
          {
            projection: {
              sessionId: 1,
              title: 1,
              userId: 1,
              teamId: 1,
              runtimeId: 1,
              firstMessage: 1,
              workspace: 1,
              parentSessionId: 1,
              linkedResources: 1,
              projectOrganization: 1,
              taskReport: 1,
              delegation: 1,
              workStop: 1,
              lastActiveAt: 1,
              transcriptUpdatedAt: 1,
              inputRequests: 1,
            },
          },
        )
        .sort({ lastActiveAt: -1 })
        .limit(300)
        .toArray()
  const workspaces = origin.shared
    ? []
    : await projectWorkspaces()
        .find(
          {
            teamId,
            ownerId: userId,
            _id: {
              $in: owned.flatMap((row) =>
                row.workspace?.workspaceId ? [row.workspace.workspaceId] : [],
              ),
            },
          },
          { projection: { branch: 1 } },
        )
        .toArray()
  const branchOf = (task: AgentConversation) =>
    workspaces.find((row) => row._id === task.workspace?.workspaceId)?.branch
  const candidates = owned
    .filter(
      (row) =>
        !row.archivedAt &&
        !row.chiefPrivate &&
        (!row.delegation?.flow ||
          (row.delegation.originId === relation.originId &&
            row.parentSessionId === relation.sourceId)) &&
        row.sessionId !== actor.sessionId &&
        (!row.workspace?.projectId ||
          origin.shared ||
          projects.some((project) => project.id === row.workspace?.projectId)) &&
        (!query.projectId || row.workspace?.projectId === query.projectId) &&
        ((!query.requestId && !origin.shared) || identifiers.includes(row.sessionId)) &&
        (!needle ||
          explicit ||
          [
            row.title,
            row.firstMessage,
            branchOf(row),
            ...(row.linkedResources?.map((link) => link.title) ?? []),
          ].some((value) => value?.toLowerCase().includes(needle))),
    )
    .sort(
      (a, b) =>
        Number(identifiers.includes(b.sessionId)) - Number(identifiers.includes(a.sessionId)),
    )
  const results = await Promise.all(
    candidates.slice(0, 12).map(async (row) => {
      const link = links.find((entry) => entry.targetId === row.sessionId)

      if (origin.shared && (!link || !(await resolveWorkChat(link)))) return
      const accepted = link ? await reconcileWorkLink(link) : undefined
      const state = await readState(row, link ? { ...link, status: accepted } : undefined)

      return {
        threadId: row.sessionId,
        title: row.title,
        mode: row.workspace?.projectId ? 'code' : 'flow',
        status: state.status,
        updatedAt: row.lastActiveAt,
        ...(!origin.shared
          ? {
              projectId: row.workspace?.projectId,
              branch: branchOf(row),
              related: Boolean(link) || (!row.delegation?.flow && row.parentSessionId === actor.sessionId),
              delivery: state.delivery,
              revisionPending: state.revisionPending,
              report: state.report?.slice(0, 600),
              request: link
                ? {
                    requestId: link.requestId,
                    messageId: link.messageId,
                    accepted: accepted ?? (link.failedAt ? 'failed' : 'pending'),
                  }
                : undefined,
            }
          : {}),
      }
    }),
  )

  const tasks = results.filter((row) => row !== undefined)
  const matches = origin.shared ? tasks.length : candidates.length

  return {
    projects: projects
      .filter((project) =>
        query.threadId || query.requestId
          ? tasks.some((task) => task.projectId === project.id)
          : query.projectId
            ? project.id === query.projectId
            : !needle || project.name.toLowerCase().includes(needle),
      )
      .slice(0, 20)
      .map((project) => ({
        projectId: project.id,
        name: project.name,
        revision: project.revision,
        computer: project.computer.deviceId.slice(-6),
      })),
    tasks,
    more: origin.shared
      ? tasks.length === 12
      : owned.length === 300 || candidates.length > tasks.length,
    matches:
      matches === 0
        ? 'none'
        : matches === 1 && (origin.shared || owned.length < 300)
          ? 'one'
          : 'multiple',
  }
}
