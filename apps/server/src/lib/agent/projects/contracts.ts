import { projectRootPath, validProjectRoot } from './project-path'
import { hasAsciiControl } from './path-characters'
import { z } from 'zod'

const name = z.string().trim().min(1).max(200)
const folderPath = z
  .string()
  .min(1)
  .max(4096)
  .transform(projectRootPath)
  .refine(
    validProjectRoot,
    'Choose an absolute folder on a local drive. Network shares and device paths are unsupported.',
  )
const id = z.string().min(1).max(320)

export const expectedWorkspaceInput = z
  .object({
    path: folderPath,
    computer: z.object({ ownerId: id, deviceId: id }).strict(),
    workspaceId: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .or(z.string().uuid())
      .optional(),
  })
  .strict()
export type ExpectedWorkspace = z.infer<typeof expectedWorkspaceInput>
export const expectedWorkspaceQueryInput = z
  .string()
  .transform((input, ctx): unknown => {
    try {
      return JSON.parse(input)
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Invalid workspace binding' })

      return z.NEVER
    }
  })
  .pipe(expectedWorkspaceInput)
  .optional()

export const relativeProjectPath = z
  .string()
  .min(1)
  .max(4096)
  .refine(
    (path) =>
      !path.startsWith('/') &&
      !/^(?:[A-Za-z]:[\\/]|\\\\)/.test(path) &&
      !hasAsciiControl(path) &&
      path
        .split('/')
        .every((part) => part && part !== '.' && part !== '..' && part.toLowerCase() !== '.git'),
    'Choose a file inside the workspace.',
  )

export const repositoryPath = relativeProjectPath.refine((path) => path.length <= 512)
export const repositoryFolders = z
  .array(repositoryPath)
  .max(8)
  .refine((paths) => new Set(paths).size === paths.length, 'Repository folders must be unique.')
const baseReference = z
  .string()
  .min(1)
  .max(512)
  .refine((ref) => !ref.startsWith('-') && !hasAsciiControl(ref))
const action = z
  .object({
    id,
    name,
    command: z.string().min(1).max(8192),
    runOnSetup: z.boolean().optional(),
    runOnSettle: z.boolean().optional(),
  })
  .strict()

export type ProjectAction = z.infer<typeof action>

export const projectSettings = z
  .object({
    defaultRuntimeId: id.optional(),
    defaultModel: id.optional(),
    workspaceMode: z.enum(['root', 'worktree']).optional(),
    branchPrefix: z.string().max(100).optional(),
    actions: z
      .array(action)
      .max(32)
      .refine(
        (actions) => new Set(actions.map((action) => action.id)).size === actions.length,
        'Action ids must be unique.',
      )
      .optional(),
    cleanupDays: z.number().int().positive().max(365).nullable().optional(),
    repositoryFolders: repositoryFolders.optional(),
  })
  .strict()
export type ProjectSettings = z.infer<typeof projectSettings>

export const createProjectInput = z
  .object({
    deviceId: id,
    rootPath: folderPath,
    name: name.optional(),
  })
  .strict()
export type CreateProjectInput = z.infer<typeof createProjectInput>

export const updateProjectInput = z
  .object({
    expectedRevision: z.number().int().positive(),
    name: name.optional(),
    icon: z.string().trim().min(1).max(32).nullable().optional(),
    settings: projectSettings.optional(),
    pinned: z.boolean().optional(),
    archived: z.boolean().optional(),
  })
  .strict()
export type UpdateProjectInput = z.infer<typeof updateProjectInput>
export const repairProjectInput = z
  .object({
    expectedRevision: z.number().int().positive(),
    rootPath: folderPath,
  })
  .strict()
export const unregisterProjectInput = z
  .object({
    expectedRevision: z.number().int().positive(),
  })
  .strict()

export const projectId = z.string().uuid()

const source = z
  .string()
  .min(1)
  .max(4096)
  .refine((value) => {
    if (hasAsciiControl(value)) return false
    if (validProjectRoot(value)) return true
    try {
      const url = new URL(value)

      return (
        ['https:', 'ssh:'].includes(url.protocol) &&
        !url.password &&
        (url.protocol !== 'https:' || !url.username)
      )
    } catch {
      return false
    }
  }, 'Choose an HTTPS, SSH, or local repository path without embedded credentials.')

export const provisionProjectInput = z.discriminatedUnion('mode', [
  createProjectInput.extend({
    mode: z.literal('create'),
    operationId: projectId,
    initGit: z.boolean().optional(),
  }),
  createProjectInput.extend({ mode: z.literal('clone'), operationId: projectId, source }),
])
export const browseProjectFoldersInput = z
  .object({ deviceId: id, path: folderPath.optional(), teamId: id.optional() })
  .strict()

export const workspaceSelection = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('root') }).strict(),
  z
    .object({
      mode: z.literal('worktree'),
      baseRef: baseReference.optional(),
      baseRefs: z
        .record(repositoryPath, baseReference)
        .refine((refs) => Object.keys(refs).length <= 8)
        .optional(),
    })
    .strict(),
  z.object({ mode: z.literal('existing'), path: folderPath }).strict(),
])
export type WorkspaceSelection = z.infer<typeof workspaceSelection>

export const projectMoveInput = z
  .object({
    operationId: projectId,
    sourceWorkspaceId: z.union([projectId, z.string().regex(/^[a-f0-9]{64}$/)]).optional(),
    projectRevision: z.number().int().positive().optional(),
    projectId,
    selection: workspaceSelection,
  })
  .strict()
export type ProjectMoveInput = z.infer<typeof projectMoveInput>
