import { createHash } from 'node:crypto'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { projectSettings } from './contracts'
import { projectFileCommand } from './file-command'
import { inspectProjectRoot, runProjectCommand } from './host'
import { projectView, projects, requireProject } from './store'
import { resolveRepositoryFolders } from './repositories'
import type { ProjectScope } from './host'

const path = '.ngertiin/project.json'
const configSchema = projectSettings
  .pick({
    workspaceMode: true,
    branchPrefix: true,
    actions: true,
    cleanupDays: true,
    repositoryFolders: true,
  })
  .extend({ version: z.literal(1) })
  .strict()

export const importProjectConfigInput = z
  .object({
    expectedRevision: z.number().int().positive(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict()

export async function previewProjectConfig(scope: ProjectScope, projectId: string) {
  const project = await requireProject(scope, projectId)
  const root = await inspectProjectRoot(
    scope,
    project.computer.deviceId,
    project.rootPath,
    project.computer.ownerId,
  )

  if (root.rootPath !== project.rootPath)
    throw new AppError(409, 'project_folder_changed', 'Repair the project folder first.')
  const response = await runProjectCommand(
    scope,
    project.computer,
    projectFileCommand(root.rootPath, { action: 'read', path }),
  )

  if (response.exitCode === 21)
    throw new AppError(404, 'project_config_missing', 'No .ngertiin/project.json file was found.')
  if (response.exitCode !== 0)
    throw new AppError(
      409,
      'project_config_unavailable',
      'The project configuration could not be read.',
    )
  let file: { data?: string; binary?: boolean; revision?: string }

  try {
    file = JSON.parse(response.stdout)
  } catch {
    throw new AppError(409, 'project_config_invalid', 'Invalid project configuration.')
  }
  if (file.binary || typeof file.data !== 'string')
    throw new AppError(409, 'project_config_invalid', 'The configuration must be JSON text.')
  const bytes = Buffer.from(file.data, 'base64')
  const sha256 = createHash('sha256').update(bytes).digest('hex')

  if (sha256 !== file.revision)
    throw new AppError(409, 'project_config_invalid', 'Invalid project configuration revision.')
  try {
    const { version: _version, ...settings } = configSchema.parse(
      JSON.parse(bytes.toString('utf8')),
    )

    return { path, sha256, settings }
  } catch {
    throw new AppError(
      400,
      'project_config_invalid',
      'Use version 1 project configuration with portable workspace, branch, actions and cleanup settings.',
    )
  }
}

/** Explicitly import a reviewed snapshot; repository changes never auto-run their commands. */
export async function importProjectConfig(
  scope: ProjectScope,
  projectId: string,
  input: z.infer<typeof importProjectConfigInput>,
) {
  const project = await requireProject(scope, projectId)
  const config = await previewProjectConfig(scope, projectId)

  if (config.sha256 !== input.sha256)
    throw new AppError(
      409,
      'project_config_changed',
      'The configuration changed. Review it again before trusting it.',
    )
  if (config.settings.repositoryFolders) {
    const rows = await resolveRepositoryFolders(project, config.settings.repositoryFolders)

    config.settings.repositoryFolders = rows.map((row) => row.relativePath)
  }
  const result = await projects().findOneAndUpdate(
    { _id: projectId, ...scope, revision: input.expectedRevision },
    {
      $set: {
        settings: { ...project.settings, ...config.settings },
        configSource: { path, sha256: config.sha256 },
        updatedAt: new Date(),
      },
      $inc: { revision: 1 },
    },
    { returnDocument: 'after' },
  )

  if (!result)
    throw new AppError(409, 'project_conflict', 'The project changed. Refresh and try again.')

  return projectView(result)
}

/** Recheck the reviewed origin at dispatch, including setup and delayed settlement. */
export async function assertProjectActionTrust(
  scope: ProjectScope,
  projectId: string,
  actions: readonly import('./contracts').ProjectAction[],
) {
  const project = await requireProject(scope, projectId)
  const changed = () =>
    new AppError(
      409,
      'project_config_changed',
      'Project actions changed. Review and trust the current configuration first.',
    )

  if (
    project.archivedAt ||
    project.unregisteredAt ||
    actions.some(
      (action) =>
        !project.settings.actions?.some(
          (item) =>
            item.id === action.id &&
            item.command === action.command &&
            (!action.runOnSetup || item.runOnSetup) &&
            (!action.runOnSettle || item.runOnSettle),
        ),
    )
  )
    throw changed()
  if (project.configSource) {
    const current = await previewProjectConfig(scope, projectId).catch(() => {
      throw changed()
    })

    if (current.sha256 !== project.configSource.sha256) throw changed()
  }
}
