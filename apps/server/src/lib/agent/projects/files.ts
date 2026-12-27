import { createHash } from 'node:crypto'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { relativeProjectPath, expectedWorkspaceInput } from './contracts'
import { runProjectCommand } from './host'
import { requireTaskCheckout, assertExpectedWorkspace } from './task-binding'
import { runCheckoutMutation } from './checkout-mutation'
import type { ProjectScope } from './host'
import type { Project } from './store'
import type { ExpectedWorkspace } from './contracts'

import { projectFileCommand, fileError, decode } from './file-command'
import {
  listing,
  pathIndex,
  results,
  fileResult,
  writeLimit,
  writeWorkspaceFileInput,
  written,
} from './file-contracts'

async function fileOperation(
  scope: ProjectScope,
  sessionId: string,
  input: Record<string, unknown>,
  expected?: ExpectedWorkspace,
) {
  const { checkout } = await requireTaskCheckout(scope, sessionId)

  assertExpectedWorkspace(checkout, expected)
  const result = await runProjectCommand(
    scope,
    checkout.computer,
    projectFileCommand(checkout.path, input),
  )

  if (result.exitCode !== 0) fileError(result.exitCode)

  return result.stdout
}

const application = z.enum([
  'Finder',
  'Files',
  'File Explorer',
  'Visual Studio Code',
  'Cursor',
  'Zed',
  'Xcode',
  'Sublime Text',
])

export const projectEditorInput = z.discriminatedUnion('action', [
  z
    .object({ action: z.literal('applications'), expectedWorkspace: expectedWorkspaceInput })
    .strict(),
  z
    .object({
      action: z.literal('open'),
      application,
      expectedWorkspace: expectedWorkspaceInput,
      path: relativeProjectPath.optional(),
    })
    .strict(),
])
export async function projectEditor(
  scope: ProjectScope,
  sessionId: string,
  input: z.infer<typeof projectEditorInput>,
) {
  const { expectedWorkspace, ...action } = input
  const result = await fileOperation(scope, sessionId, { path: '', ...action }, expectedWorkspace)

  return decode(result, z.object({ available: z.array(application) }))
}

export async function browseWorkspace(
  scope: ProjectScope,
  sessionId: string,
  path: string,
  expected?: ExpectedWorkspace,
) {
  return decode(await fileOperation(scope, sessionId, { action: 'list', path }, expected), listing)
}

export async function indexWorkspace(
  scope: ProjectScope,
  sessionId: string,
  expected?: ExpectedWorkspace,
) {
  return decode(
    await fileOperation(scope, sessionId, { action: 'index', path: '' }, expected),
    pathIndex,
  )
}

/** A draft has no checkout yet, so it indexes the registered project root. */
export async function indexProject(project: Project) {
  const result = await runProjectCommand(
    { ownerId: project.ownerId, teamId: project.teamId },
    project.computer,
    projectFileCommand(project.rootPath, { action: 'index', path: '' }),
  )

  if (result.exitCode !== 0) fileError(result.exitCode)

  return decode(result.stdout, pathIndex)
}

export async function searchWorkspace(
  scope: ProjectScope,
  sessionId: string,
  query: string,
  expected?: ExpectedWorkspace,
  content = false,
) {
  return decode(
    await fileOperation(scope, sessionId, { action: 'search', path: '', query, content }, expected),
    results,
  )
}

// Only expose non-executable formats identified from bytes. Never forward a
// claimed content type or a host path to a browser or native file opener.
function previewType(bytes: Buffer) {
  const starts = (value: string) => bytes.subarray(0, value.length).toString('latin1') === value

  if (starts('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (starts('\xff\xd8\xff')) return 'image/jpeg'
  if (starts('GIF87a') || starts('GIF89a')) return 'image/gif'
  if (starts('RIFF')) {
    const format = bytes.subarray(8, 12).toString('latin1')

    if (format === 'WEBP') return 'image/webp'
    if (format === 'WAVE') return 'audio/wav'
  }
  if (starts('%PDF-')) return 'application/pdf'
  if (starts('ID3') || starts('\xff\xfb')) return 'audio/mpeg'
  if (starts('OggS')) return 'audio/ogg'
  if (bytes.subarray(4, 8).toString('latin1') === 'ftyp') return 'video/mp4'
  if (starts('\x1a\x45\xdf\xa3')) return 'video/webm'
}

export async function readWorkspaceFile(
  scope: ProjectScope,
  sessionId: string,
  path: string,
  expected?: ExpectedWorkspace,
  preview = false,
) {
  const file = decode(
    await fileOperation(scope, sessionId, { action: 'read', path, preview }, expected),
    fileResult,
  )

  if (file.binary && !preview)
    return { size: file.size, revision: file.revision, binary: true, editable: false, text: null }
  const bytes = Buffer.from(file.data ?? '', 'base64')

  if (
    bytes.length !== file.size ||
    createHash('sha256').update(bytes).digest('hex') !== file.revision
  )
    throw new AppError(
      502,
      'project_file_invalid',
      'The computer returned an invalid file preview.',
    )
  const mime = preview ? previewType(bytes) : undefined

  if (file.binary || mime)
    return {
      size: file.size,
      revision: file.revision,
      binary: true,
      editable: false,
      text: null,
      preview: mime ? { mime, data: file.data ?? '' } : undefined,
    }

  return {
    size: file.size,
    revision: file.revision,
    binary: false,
    editable: file.size <= writeLimit,
    text: bytes.toString('utf8'),
  }
}

export async function writeWorkspaceFile(
  scope: ProjectScope,
  sessionId: string,
  input: z.infer<typeof writeWorkspaceFileInput>,
) {
  const { checkout } = await requireTaskCheckout(scope, sessionId)

  assertExpectedWorkspace(checkout, input.expectedWorkspace)
  const command = projectFileCommand(checkout.path, {
    action: 'write',
    path: input.path,
    text: input.text,
    expectedRevision: input.expectedRevision,
  })

  try {
    const result = await runCheckoutMutation(
      scope,
      checkout,
      input.operationId,
      'file_edit',
      JSON.stringify([
        checkout.path,
        input.path,
        input.expectedRevision,
        createHash('sha256').update(input.text).digest('hex'),
      ]),
      command,
      async () =>
        assertExpectedWorkspace(
          (await requireTaskCheckout(scope, sessionId)).checkout,
          input.expectedWorkspace ?? checkout,
        ),
    )

    return decode(result.output, written)
  } catch (error) {
    if (error instanceof AppError && error.code === 'project_operation_failed')
      fileError((error.details as { exitCode?: number } | undefined)?.exitCode ?? 1)
    throw error
  }
}

export {
  browseWorkspaceInput,
  readWorkspaceFileInput,
  searchWorkspaceInput,
  indexWorkspaceInput,
  writeWorkspaceFileInput,
  workspaceAttachmentInput,
  importWorkspaceAttachmentInput,
} from './file-contracts'
export { projectFileCommand } from './file-command'
export { workspaceAttachment, importWorkspaceAttachment } from './file-attachments'
