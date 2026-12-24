import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { ObjectId } from 'mongodb'
import { config } from '@/config'
import { getStorageProvider } from '@/lib/storage'
import { isCloud } from '@/lib/instance/cloud'
import { issueDownload } from '@/lib/file-transfer/cloud-links'
import { checkStoredItem, loadGroup } from '@/lib/file-transfer/service-shared'
import { getTransferGroup } from '@/lib/file-transfer/service'
import { fileTransferItems } from '@/models'
import { agentMessages } from '../db/shared'
import { requireTaskCheckout, assertExpectedWorkspace } from './task-binding'
import { runCheckoutMutation } from './checkout-mutation'
import { operationStatus } from './operations'
import type { ProjectScope } from './host'

import {
  workspaceAttachmentInput,
  importWorkspaceAttachmentInput,
  revision,
} from './file-contracts'
import { projectFileCommand, decode, fileError } from './file-command'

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
    const provider = getStorageProvider(scope.teamId)

    checkStoredItem(group, file, provider)
    const { url } = isCloud() ? await issueDownload(group, input.fileId) : await provider.presignDownload(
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
