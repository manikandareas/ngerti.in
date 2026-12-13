import { createHash } from 'node:crypto'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { ObjectId } from 'mongodb'
import { config } from '@/config'
import { getStorageProvider } from '@/lib/storage'
import { loadGroup } from '@/lib/file-transfer/service-shared'
import { getTransferGroup } from '@/lib/file-transfer/service'
import { fileTransferItems } from '@/models'
import { agentMessages } from '../db/shared'
import {
  relativeProjectPath,
  expectedWorkspaceInput,
  expectedWorkspaceQueryInput,
} from './contracts'
import { quoteProjectArgument as quote, runProjectCommand } from './host'
import { requireTaskCheckout, assertExpectedWorkspace } from './task-binding'
import { runCheckoutMutation } from './checkout-mutation'
import { PROJECT_FILE_PROGRAM } from './file-program'
import { operationStatus } from './operations'
import type { ProjectScope } from './host'
import type { ExpectedWorkspace } from './contracts'

const readLimit = 512 * 1024
const writeLimit = 48 * 1024
const teamId = z.string().optional()
const revision = z.string().regex(/^[a-f0-9]{64}$/)

export const browseWorkspaceInput = z
  .object({
    path: relativeProjectPath.or(z.literal('')).default(''),
    teamId,
    expectedWorkspace: expectedWorkspaceQueryInput,
  })
  .strict()
export const readWorkspaceFileInput = z
  .object({
    path: relativeProjectPath,
    teamId,
    preview: z.literal('1').optional(),
    expectedWorkspace: expectedWorkspaceQueryInput,
  })
  .strict()
export const searchWorkspaceInput = z
  .object({
    query: z.string().trim().min(1).max(200),
    content: z.literal('1').optional(),
    teamId,
    expectedWorkspace: expectedWorkspaceQueryInput,
  })
  .strict()
export const writeWorkspaceFileInput = z
  .object({
    operationId: z.string().uuid(),
    path: relativeProjectPath,
    expectedRevision: revision.nullable(),
    expectedWorkspace: expectedWorkspaceInput.optional(),
    text: z
      .string()
      .max(writeLimit)
      .refine(
        (text) => !text.includes('\0') && Buffer.byteLength(text, 'utf8') <= writeLimit,
        'Text editing is limited to 48 KiB.',
      ),
  })
  .strict()
const transferId = z.string().regex(/^[a-f0-9]{24}$/i)
const sourceAttachment = {
  messageId: z.string().min(1).max(320),
  groupId: transferId,
}

export const workspaceAttachmentInput = z.object({ ...sourceAttachment, teamId }).strict()
export const importWorkspaceAttachmentInput = z
  .object({
    ...sourceAttachment,
    fileId: transferId,
    operationId: z.string().uuid(),
    path: relativeProjectPath,
    expectedWorkspace: expectedWorkspaceInput,
  })
  .strict()
const listing = z.object({
  entries: z.array(z.object({ name: z.string(), kind: z.enum(['file', 'directory']) })).max(500),
  truncated: z.boolean(),
})
const results = z.object({
  entries: z
    .array(
      z.object({
        path: relativeProjectPath,
        kind: z.enum(['file', 'directory']),
        line: z.number().int().positive().optional(),
        column: z.number().int().positive().optional(),
        snippet: z.string().max(240).optional(),
      }),
    )
    .max(100),
  truncated: z.boolean(),
})
const fileResult = z.object({
  size: z.number().int().min(0).max(readLimit),
  revision,
  binary: z.boolean(),
  data: z.string().optional(),
})
const written = z.object({ size: z.number().int().min(0).max(writeLimit), revision })

export function projectFileCommand(root: string, input: Record<string, unknown>) {
  const encoded = Buffer.from(JSON.stringify({ ...input, root }), 'utf8').toString('base64')

  if (encoded.length > 94_000)
    throw new AppError(413, 'project_file_too_large', 'This text is too large for an inline edit.')
  const args = quote(PROJECT_FILE_PROGRAM) + ' -- ' + quote(encoded)

  return (
    'runner=$(command -v node || command -v bun) || exit 23; exec "$runner" --input-type=module -e ' +
    args
  )
}
function fileError(exitCode: number): never {
  if (exitCode === 17)
    throw new AppError(
      409,
      'project_file_changed',
      'This file changed since it was opened. Reload it before saving.',
    )
  if (exitCode === 18 || exitCode === 19)
    throw new AppError(
      403,
      'project_file_forbidden',
      'Choose a regular file inside this workspace.',
    )
  if (exitCode === 20)
    throw new AppError(
      413,
      'project_file_too_large',
      'This file exceeds the preview or edit limit.',
    )
  if (exitCode === 21)
    throw new AppError(404, 'project_file_missing', 'The file is no longer present.')
  if (exitCode === 22)
    throw new AppError(
      400,
      'project_file_type',
      'Choose a regular file or folder of the required type.',
    )
  if (exitCode === 25)
    throw new AppError(
      409,
      'project_editor_unavailable',
      'This application is unavailable on the checkout computer. Choose another editor or refresh the list.',
    )
  if (exitCode === 24)
    throw new AppError(
      409,
      'project_attachment_failed',
      'The attachment could not be downloaded completely. No file was added.',
    )
  throw new AppError(
    409,
    'project_file_unavailable',
    'The computer could not complete this file operation.',
  )
}
function decode<T>(output: string, schema: z.ZodType<T>): T {
  try {
    return schema.parse(JSON.parse(output))
  } catch {
    throw new AppError(
      502,
      'project_file_invalid',
      'The computer returned an invalid file response.',
    )
  }
}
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
      preview: mime ? { mime, data: bytes.toString('base64') } : undefined,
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

/** Chat transfer groups are team-shareable by ID. Import additionally requires the
 * original attachment reference in this account-owned Task's persisted transcript. */
async function requireWorkspaceAttachment(
  scope: ProjectScope,
  sessionId: string,
  input: { messageId: string; groupId: string },
) {
  const message = await agentMessages().findOne(
    {
      sessionId,
      userId: scope.ownerId,
      messageId: input.messageId,
      role: 'user',
      $or: [
        { parts: { $elemMatch: { type: 'transfer-upload', groupId: input.groupId } } },
        {
          parts: {
            $elemMatch: {
              type: 'data-attachment',
              'data.type': 'transfer-upload',
              'data.groupId': input.groupId,
            },
          },
        },
      ],
    },
    { projection: { _id: 1 } },
  )

  if (!message)
    throw new AppError(
      404,
      'project_attachment_missing',
      'This attachment is not in the task history.',
    )
  const transferScope = { teamId: new ObjectId(scope.teamId), userId: scope.ownerId, sessionId }
  const group = await loadGroup(transferScope, input.groupId)

  if (group.direction !== 'upload')
    throw new AppError(404, 'project_attachment_missing', 'This is not an uploaded attachment.')

  return { transferScope, group }
}

export async function workspaceAttachment(
  scope: ProjectScope,
  sessionId: string,
  input: z.infer<typeof workspaceAttachmentInput>,
) {
  await requireTaskCheckout(scope, sessionId)
  const { transferScope } = await requireWorkspaceAttachment(scope, sessionId, input)

  return getTransferGroup(transferScope, input.groupId)
}

export async function importWorkspaceAttachment(
  scope: ProjectScope,
  sessionId: string,
  input: z.infer<typeof importWorkspaceAttachmentInput>,
) {
  const assertBinding = async () => {
    const { checkout } = await requireTaskCheckout(scope, sessionId)

    assertExpectedWorkspace(checkout, input.expectedWorkspace)

    return checkout
  }
  const checkout = await assertBinding()
  const prior = await operationStatus(scope, input.operationId).catch((error: unknown) => {
    if (error instanceof AppError && error.code === 'project_operation_missing') return null
    throw error
  })

  if (prior && prior.kind !== 'file_import')
    throw new AppError(
      409,
      'project_operation_conflict',
      'This operation already has different parameters.',
    )
  const background = !prior || prior.status === 'pending' || prior.background === true
  let command = ''

  if (!prior || prior.status === 'pending') {
    const { transferScope, group } = await requireWorkspaceAttachment(scope, sessionId, input)
    const file = await fileTransferItems().findOne({
      _id: new ObjectId(input.fileId),
      groupId: group._id,
      teamId: transferScope.teamId,
      status: 'ready',
    })
    const size = file?.actualSize ?? file?.declaredSize ?? 0

    if (!file || size <= 0 || !Number.isSafeInteger(size) || size > config.fileTransfer.maxBytes)
      throw new AppError(
        404,
        'project_attachment_missing',
        'This attachment is not available to import.',
      )
    const { url } = await getStorageProvider(scope.teamId).presignDownload(
      {
        bucket: file.bucket,
        region: file.region,
        key: file.objectKey,
      },
      file.fileName,
      config.fileTransfer.presignExpirySeconds,
    )

    command = projectFileCommand(checkout.path, {
      action: 'import',
      background,
      path: input.path,
      url,
      size,
    })
  }
  try {
    const result = await runCheckoutMutation(
      scope,
      checkout,
      input.operationId,
      'file_import',
      JSON.stringify([
        sessionId,
        checkout.workspaceId,
        checkout.path,
        input.messageId,
        input.groupId,
        input.fileId,
        input.path,
      ]),
      command,
      async () => {
        await assertBinding()
        await requireWorkspaceAttachment(scope, sessionId, input)
      },
      background ? 'file_import' : undefined,
    )

    return decode(
      result.output,
      z.object({ size: z.number().int().positive().max(config.fileTransfer.maxBytes), revision }),
    )
  } catch (error) {
    if (error instanceof AppError && error.code === 'project_attachment_pending')
      return { pending: true as const, operation: await operationStatus(scope, input.operationId) }
    if (error instanceof AppError && error.code === 'project_operation_failed') {
      const code = (error.details as { exitCode?: number } | undefined)?.exitCode ?? 1

      if (code === 17)
        throw new AppError(
          409,
          'project_file_changed',
          'A file already exists at this destination. Choose a new path.',
        )
      fileError(code)
    }
    throw error
  }
}
