import { ObjectId } from 'mongodb'

import type { getStorageProvider } from '@/lib/storage'
import type {
  FileTransferDirection,
  FileTransferGroup,
  FileTransferGroupStatus,
  FileTransferItem,
} from '@/models'

import { requireCurrentActors } from '@/lib/entitlements/membership'
import { isCloud } from '@/lib/instance/cloud'
import { issueDownload } from './cloud-links'
import type { Ticket, LinkViewer } from './cloud-links'
import { config } from '@/config'
import { AppError } from '@/lib/errors'
import { fileTransferGroups } from '@/models'

export type TransferScope = {
  teamId: ObjectId
  userId: string
  ticket?: Ticket
  viewerId?: string
  channelId?: string
  // Present in agent context; scopes the group to a conversation.
  sessionId?: string
  routineStreamId?: string
  producerStreamId?: string
}

export type FileIntentInput = {
  fileName: string
  relPath?: string
  size: number
  contentType?: string | null
}

export type CreatedItemView = {
  id: string
  fileName: string
  relPath: string
  uploadUrl: string
  expiresAt: string
}

export type CreatedTransferView = {
  groupId: string
  direction: FileTransferDirection
  status: FileTransferGroupStatus
  expiresAt: string
  files: CreatedItemView[]
}

export type ResolvedFileView = {
  id: string
  fileName: string
  relPath: string
  size: number | null
  contentType: string | null
  status: FileTransferItem['status']
  // Present only for items that are ready to download.
  downloadUrl?: string
  downloadExpiresAt?: string
}

export type TransferGroupView = {
  groupId: string
  direction: FileTransferDirection
  status: FileTransferGroupStatus
  label: string | null
  createdAt: string
  expiresAt: string
  files: ResolvedFileView[]
}

export function objectKey(teamId: ObjectId, groupId: ObjectId, itemId: ObjectId): string {
  return `transfers/${teamId.toHexString()}/${groupId.toHexString()}/${itemId.toHexString()}`
}

export function checkStoredItem(
  group: FileTransferGroup, item: FileTransferItem, provider?: ReturnType<typeof getStorageProvider>,
) {
  if (!isCloud()) return
  if (!group.teamId.equals(item.teamId) || !group._id.equals(item.groupId) ||
    item.objectKey !== objectKey(group.teamId, group._id, item._id) ||
    (provider && (item.storageProvider !== provider.id || item.bucket !== provider.bucket || item.region !== provider.region)))
    throw new AppError(404, 'file_not_found', 'Downloadable file not found')
}

function formatTransferSize(bytes: number): string {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB', 'PiB']
  let value = bytes
  let unit = 0

  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }

  return `${Number(value.toFixed(2))} ${units[unit]}`
}

export function validateInputs(files: FileIntentInput[]): void {
  const cfg = config.fileTransfer

  if (files.length === 0) {
    throw new AppError(400, 'no_files', 'At least one file is required')
  }
  if (files.length > cfg.maxFiles) {
    throw new AppError(
      413,
      'too_many_files',
      `At most ${String(cfg.maxFiles)} files per transfer`,
      {
        max: cfg.maxFiles,
        requested: files.length,
      },
    )
  }
  let total = 0

  for (const f of files) {
    if (!f.fileName.trim()) {
      throw new AppError(400, 'invalid_file_name', 'File name is required')
    }
    if (!Number.isSafeInteger(f.size) || f.size <= 0 || f.size > cfg.maxBytes) {
      throw new AppError(
        413,
        'file_too_large',
        `Each file must be between 1 B and ${formatTransferSize(cfg.maxBytes)}`,
        {
          max: cfg.maxBytes,
          fileName: f.fileName,
          size: f.size,
        },
      )
    }
    total += f.size
  }
  if (total > cfg.maxTotalBytes) {
    throw new AppError(
      413,
      'transfer_too_large',
      `Total transfer exceeds ${formatTransferSize(cfg.maxTotalBytes)}`,
      {
        max: cfg.maxTotalBytes,
        total,
      },
    )
  }
}

export async function loadGroup(scope: TransferScope, groupId: string): Promise<FileTransferGroup> {
  if (!ObjectId.isValid(groupId)) {
    throw new AppError(400, 'invalid_id', `Invalid transfer group id: ${groupId}`)
  }
  // Legacy installations allow same-team sharing by ID. Cloud resolves explicit
  // channel attachments under their verified poster, never an arbitrary member.
  const group = await fileTransferGroups().findOne({
    _id: new ObjectId(groupId),
    teamId: scope.teamId,
    ...(isCloud() ? { userId: scope.userId } : {}),
    ...(isCloud() && scope.sessionId ? { $or: [{ sessionId: scope.sessionId }, { sessionId: { $exists: false } }] } : {}),
  })

  if (!group) {
    throw new AppError(404, 'transfer_not_found', 'File transfer not found')
  }
  if (group.expiresAt.getTime() <= Date.now()) {
    throw new AppError(410, 'transfer_expired', 'File transfer has expired')
  }

  if (isCloud()) await requireCurrentActors(scope.teamId.toHexString(), [group.userId], group.createdAt)

  return group
}

export function groupStatusFrom(items: FileTransferItem[]): FileTransferGroupStatus {
  const ready = items.filter((i) => i.status === 'ready').length

  if (ready === items.length) return 'ready'
  if (ready === 0) return 'failed'

  return 'partial'
}

export async function view(
  group: FileTransferGroup,
  items: FileTransferItem[],
  provider?: ReturnType<typeof getStorageProvider>,
  viewer?: LinkViewer,
): Promise<TransferGroupView> {
  const files: ResolvedFileView[] = []

  for (const item of items) {
    checkStoredItem(group, item, provider)
    const base: ResolvedFileView = {
      id: item._id.toHexString(),
      fileName: item.fileName,
      relPath: item.relPath ?? item.fileName,
      size: item.actualSize ?? item.declaredSize ?? null,
      contentType: item.contentType,
      status: item.status,
    }

    if (provider && item.status === 'ready') {
      const presigned = isCloud() ? await issueDownload(group, base.id, viewer) : await provider.presignDownload(
        { bucket: item.bucket, region: item.region, key: item.objectKey },
        item.fileName,
        config.fileTransfer.presignExpirySeconds,
      )

      base.downloadUrl = presigned.url
      base.downloadExpiresAt = presigned.expiresAt.toISOString()
    }
    files.push(base)
  }

  return {
    groupId: group._id.toHexString(),
    direction: group.direction,
    status: group.status,
    label: group.label ?? null,
    createdAt: group.createdAt.toISOString(),
    expiresAt: group.expiresAt.toISOString(),
    files,
  }
}
