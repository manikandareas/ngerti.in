import { assignmentWorkspaceInput } from './projects/delegation-workspace'
import { listProjects } from './projects/store'
import { runtimeMatchesProjectComputer } from './projects/computer'
import { resolveProjectComputer } from './projects/host'
import { tool } from 'ai'
import { z } from 'zod'

import {
  assignBotTask,
  listBotAssignments,
  cancelBotAssignment,
  reportAssignment,
} from './bot-assignments'
import { TASK_STATUSES } from './task-reports'
import { botAvatarSchema } from './bot-avatars'
import { listManagedBots, ownedBot, requireChief, updateManagedBot } from './bot-management'
import { getSessionBypass } from './auto-mode/store'
import { setAgentThreadArchived, updateThread } from './thread-bridge'
import { currentPick } from './thread-runtime'
import { withLabel } from './tools-skilled/labeling'
import { createTrigger, listTriggers, updateTrigger, deleteTrigger } from './trigger-service'
import { agentTriggers } from './trigger-db'
import { ObjectId } from 'mongodb'

import type { ThreadActor } from './thread-bridge'

const botId = z.string().min(1).max(128)
const profile = {
  name: z.string().trim().min(1).max(120).optional(),
  avatar: botAvatarSchema.optional(),
  instructions: z.string().trim().max(8000).optional(),
  runtimeId: z.string().min(1).max(320).optional(),
  model: z.string().min(1).max(500).optional(),
  effort: z.string().min(1).max(100).optional(),
  fullAccess: z.literal(false).optional(),
}
const name = z.string().trim().min(1).max(100)
const instruction = z.string().trim().min(1).max(8000)
const routineId = z.string().regex(/^[a-f0-9]{24}$/)
const schedule = {
  cronExpression: z.string().min(1).max(120),
  timeZone: z.string().min(1).max(100),
}

export function createBotManagementTools(actor: ThreadActor) {
  const define = <T extends z.ZodRawShape>(
    description: string,
    shape: T,
    execute: (value: z.infer<z.ZodObject<T>>) => Promise<unknown>,
  ) => withLabel(tool({ description, inputSchema: z.object(shape).strict(), execute }), shape)

  async function change(id: string, input: z.infer<z.ZodObject<typeof profile>>) {
    await requireChief(actor)
    await ownedBot(actor, id)
    const { name, avatar, instructions, ...settings } = input
    const patch = {
      ...(name === undefined ? {} : { title: name }),
      ...(avatar === undefined ? {} : { avatar }),
      ...(instructions === undefined ? {} : { instructions }),
    }

    const hasSettings = [
      settings.runtimeId,
      settings.model,
      settings.effort,
      settings.fullAccess,
    ].some((value) => value !== undefined)

    if (!Object.keys(patch).length && !hasSettings) throw new Error('No changes provided.')
    const changed = []

    try {
      if (Object.keys(patch).length) changed.push(await updateManagedBot(actor, id, patch))
      if (hasSettings) changed.push(await updateThread(actor, id, settings))

      return { ok: true, changes: changed }
    } catch (error) {
      return {
        ok: false,
        changes: changed,
        error:
          error instanceof Error
            ? error.message
            : 'Change failed. Read the Bot to reconcile its settings.',
      }
    }
  }

  async function routine(id: string) {
    await requireChief(actor)
    const found = await agentTriggers().findOne({
      _id: new ObjectId(id),
      userId: actor.userId,
      teamId: actor.teamId,
    })

    if (!found?.targetSessionId || found.triggerType === 'webhook')
      throw new Error('Routine not found.')
    await ownedBot(actor, found.targetSessionId)

    return found
  }

  return {
    list_bot_projects: define(
      'List registered Projects on the selected specialist Bot’s existing Computer that you may manage. Use a returned projectId when assigning explicit Project work.',
      { workerBotId: botId },
      async ({ workerBotId }) => {
        await requireChief(actor)
        const worker = await ownedBot(actor, workerBotId)
        const scope = { ownerId: actor.userId, teamId: actor.teamId }
        const projects = (await listProjects(scope)).filter(
          (project) =>
            !project.archivedAt &&
            runtimeMatchesProjectComputer(worker.runtimeId, project.computer),
        )
        const visible = await Promise.all(
          projects.map(async (project) => {
            try {
              await resolveProjectComputer(
                scope,
                project.computer.deviceId,
                project.computer.ownerId,
              )
            } catch {
              return null
            }

            return {
              projectId: project.id,
              name: project.name,
              rootPath: project.rootPath,
              canWorktree:
                project.repositoryRoot === project.rootPath ||
                Boolean(project.settings.repositoryFolders?.length),
            }
          }),
        )

        return { projects: visible.filter(Boolean) }
      },
    ),
    assign_bot_task: define(
      'Assign a bounded task to an existing owned specialist Bot, with a stable request id. For a private briefing reply, use the requestId and workerBotId supplied for that owner post. If unclear, ask before delegating. The worker reports results separately. For Project work select a workspace; work runs in a Task under the specialist Bot, not by changing the Bot chat. Use only for the owner’s requested work.',
      {
        workerBotId: botId,
        requestId: z.string().min(1).max(128),
        instruction,
        completionCriteria: z.array(z.string().trim().min(1).max(500)).min(1).max(10),
        workspace: assignmentWorkspaceInput
          .optional()
          .describe(
            'For Project work, choose inherit/isolated from the current Project Task, or explicitly name a registered projectId and checkout selection on the specialist Bot’s Computer. A separate Task under the specialist owns the workspace; its persistent Bot chat does not move.',
          ),
      },
      (input) => assignBotTask(actor, input),
    ),
    list_bot_assignments: define(
      'List your Bot assignments, including queued work, reported results and blockers.',
      {
        workerBotId: botId.optional(),
      },
      ({ workerBotId }) => listBotAssignments(actor, workerBotId),
    ),
    cancel_bot_assignment: define(
      'Withdraw only the specified queued assignment. Never stops unrelated work.',
      {
        assignmentId: z.string().regex(/^[a-f0-9]{64}$/),
      },
      ({ assignmentId }) => cancelBotAssignment(actor, assignmentId),
    ),
    list_bots: define(
      'List your active Bots in this workspace, their standing remit, runtime, presence and open questions.',
      {
        cursor: z.string().max(64).optional(),
      },
      ({ cursor }) => listManagedBots(actor, cursor),
    ),
    read_bot: define(
      'Read the configuration of an owned Bot, without credentials or private runtime internals.',
      { botId },
      async ({ botId }) => {
        await requireChief(actor)
        const bot = await ownedBot(actor, botId, true)

        return {
          session_id: bot.sessionId,
          name: bot.title,
          instructions: bot.instructions ?? '',
          isChiefOfStaff: bot.sessionId === actor.sessionId,
          archived: Boolean(bot.archivedAt),
          runtime_id: bot.runtimeId,
          runtime: bot.runtimeLabel,
          ...currentPick(bot),
          fullAccess: await getSessionBypass(botId, actor.userId),
        }
      },
    ),
    update_bot: define(
      'Update another owned Bot’s profile or model/runtime settings for the owner’s requested work. Read it first; only the person can widen permissions.',
      { botId, ...profile },
      ({ botId, ...input }) => change(botId, input),
    ),
    update_bots: define(
      'Apply the same requested profile or model change to selected owned Bots. Each Bot is checked independently.',
      {
        botIds: z.array(botId).min(1).max(20),
        ...profile,
      },
      async ({ botIds, ...input }) => {
        await requireChief(actor)
        const results = []

        for (const id of new Set(botIds)) {
          try {
            results.push({ botId: id, ...(await change(id, input)) })
          } catch (error) {
            results.push({
              botId: id,
              ok: false,
              error: error instanceof Error ? error.message : 'Change failed.',
            })
          }
        }

        return { results }
      },
    ),
    archive_bot: define(
      'Archive or restore an owned Bot when the owner requests it. Archiving preserves chats and files and does not stop active work.',
      {
        botId,
        archived: z.boolean(),
      },
      async ({ botId, archived }) => {
        await requireChief(actor)
        await ownedBot(actor, botId, true)
        if (botId === actor.sessionId) throw new Error('The owner can archive this Bot in the app.')

        return setAgentThreadArchived(actor, botId, archived)
      },
    ),
    list_bot_routines: define(
      'List the schedules and status of an owned Bot’s Routines.',
      { botId },
      async ({ botId }) => {
        await requireChief(actor)
        await ownedBot(actor, botId)

        return {
          routines: (await listTriggers(actor, botId)).filter(
            (entry) => entry.triggerType !== 'webhook',
          ),
        }
      },
    ),
    create_bot_routine: define(
      'Schedule requested recurring work for an owned Bot. Check existing routines first. Use a stable requestId for retries. Never schedule work just because it was proposed.',
      {
        botId,
        name,
        instruction,
        ...schedule,
        requestId: z.string().min(1).max(128),
      },
      async ({ botId, name, instruction, cronExpression, timeZone, requestId }) => {
        await requireChief(actor)
        await ownedBot(actor, botId)

        return createTrigger(
          {
            targetSessionId: botId,
            name,
            messageTemplate: instruction,
            triggerType: 'cron',
            cronExpression,
            timeZone,
            dedupeKey: `chief:${actor.sessionId}:${requestId}`,
          },
          {
            userId: actor.userId,
            teamId: actor.teamId,
            sessionId: actor.sessionId,
            source: 'agent',
            sourceContext: { sessionId: actor.sessionId },
          },
        )
      },
    ),
    update_bot_routine: define(
      'Change or pause an owned Bot’s existing routine within the requested remit.',
      {
        routineId,
        name: name.optional(),
        instruction: instruction.optional(),
        cronExpression: schedule.cronExpression.optional(),
        timeZone: schedule.timeZone.optional(),
        enabled: z.boolean().optional(),
      },
      async ({ routineId, instruction, ...patch }) => {
        await routine(routineId)

        return updateTrigger(routineId, actor, {
          ...patch,
          ...(instruction === undefined ? {} : { messageTemplate: instruction }),
        })
      },
    ),
    delete_bot_routine: define(
      'Remove an owned Bot’s routine only when the person explicitly requests removal.',
      { routineId },
      async ({ routineId }) => {
        await routine(routineId)
        await deleteTrigger(routineId, actor)

        return { deleted: true }
      },
    ),
  }
}

export function createAssignmentReportTool(actor: ThreadActor) {
  const shape = {
    assignmentId: z.string().regex(/^[a-f0-9]{64}$/),
    reportId: z.string().min(1).max(128),
    status: z.enum(TASK_STATUSES),
    summary: z.string().trim().min(1).max(3000),
  }

  return withLabel(
    tool({
      description:
        'Report a material result or blocker for the assignment you received. Use ready for review, done only after verification. Do not include secrets.',
      inputSchema: z.object(shape).strict(),
      execute: (input) => reportAssignment(actor, input),
    }),
    shape,
  )
}
