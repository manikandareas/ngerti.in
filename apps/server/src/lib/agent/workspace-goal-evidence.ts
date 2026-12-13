import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { getStorageProvider } from '@/lib/storage'
import { fileTransferGroups, fileTransferItems } from '@/models'

import type { FileTransferItem } from '@/models'
import type { StorageProvider } from '@/lib/storage'

export const goalVerificationInput = z.strictObject({
  checks: z
    .array(
      z.strictObject({
        title: z.string().trim().min(1).max(160),
        artifact_name: z
          .string()
          .regex(/^[^/\\\r\n]{1,160}$/u)
          .refine((name) => !name.includes('\0') && name !== '.' && name !== '..'),
        exact_text: z.string().min(1).max(16_384).optional(),
      }),
    )
    .min(1)
    .max(8)
    .refine((checks) => new Set(checks.map((check) => check.artifact_name)).size === checks.length),
  attempt_limit: z.number().int().min(1).max(20).default(3),
})

export type GoalVerification = z.infer<typeof goalVerificationInput> & {
  attemptsUsed: number
  accepted: { name: string; groupId: string }[]
}

export type EvidenceScope = {
  teamId: string
  sessionId: string
  actorId: string
  startedAt: Date
  evidenceIds: string[]
  producerStreamId?: string
}

export async function checkRoutineFile(
  scope: Omit<EvidenceScope, 'evidenceIds'>,
  routineStreamId: string,
  condition: { artifactName: string; exactText: string },
) {
  const teamId = new ObjectId(scope.teamId)
  const groups = await fileTransferGroups()
    .find(
      {
        teamId,
        sessionId: scope.sessionId,
        userId: scope.actorId,
        routineStreamId,
        direction: 'download',
        createdAt: { $gte: scope.startedAt },
      },
      { projection: { _id: 1, expiresAt: 1, status: 1 } },
    )
    .toArray()
  const file = await fileTransferItems().findOne(
    {
      teamId,
      fileName: condition.artifactName,
      groupId: { $in: groups.map((group) => group._id) },
    },
    { sort: { createdAt: -1, _id: -1 } },
  )

  if (!file) return 'missing'
  const group = groups.find(({ _id }) => _id.equals(file.groupId))

  if (
    !group ||
    !['ready', 'partial'].includes(group.status) ||
    group.expiresAt <= new Date() ||
    file.status !== 'ready' ||
    !file.actualSize ||
    file.actualSize > 65_536
  )
    return 'unavailable'
  try {
    const provider = getStorageProvider(scope.teamId)

    if ((await provider.headObject(objectRef(file)))?.size !== file.actualSize) return 'unavailable'
    const matched = await matchesText(provider, file, condition.exactText)

    return matched === null ? 'unavailable' : matched ? 'matched' : 'mismatch'
  } catch {
    return 'unavailable'
  }
}

export async function verifyWorkspaceGoalEvidence(
  scope: EvidenceScope,
  verification?: GoalVerification,
  contributions: EvidenceScope[] = [],
) {
  const teamId = new ObjectId(scope.teamId)
  const requestedIds = new Set([scope, ...contributions].flatMap((source) => source.evidenceIds))
  const groups = await fileTransferGroups()
    .find(
      {
        teamId,
        $or: [scope, ...contributions].map((source) => ({
          _id: { $in: source.evidenceIds.map((id) => new ObjectId(id)) },
          sessionId: source.sessionId,
          userId: source.actorId,
          createdAt: { $gte: source.startedAt },
          ...(source.producerStreamId ? { producerStreamId: source.producerStreamId } : {}),
        })),
        direction: 'download',
        status: 'ready',
        expiresAt: { $gt: new Date() },
      },
      { projection: { _id: 1 } },
    )
    .toArray()
  const files = await fileTransferItems()
    .find({
      teamId,
      groupId: { $in: groups.map((group) => group._id) },
      status: 'ready',
      actualSize: { $gt: 0 },
    })
    .toArray()
  const provider = files.length ? getStorageProvider(scope.teamId) : undefined
  const confirmed: FileTransferItem[] = []

  for (const file of files) {
    const object = await provider?.headObject(objectRef(file))

    if (object?.size === file.actualSize) confirmed.push(file)
  }
  const confirmedGroups = new Set(confirmed.map((file) => file.groupId.toHexString()))
  const confirmedFileIds = new Set(confirmed.map((file) => file._id.toHexString()))
  const incompleteGroups = new Set(
    files
      .filter((file) => !confirmedFileIds.has(file._id.toHexString()))
      .map((file) => file.groupId.toHexString()),
  )
  const confirmedEvidenceIds = [...confirmedGroups].filter((id) => !incompleteGroups.has(id))
  const confirmedFiles = confirmed.map((file) => ({
    groupId: file.groupId.toHexString(),
    fileId: file._id.toHexString(),
    name: file.fileName,
  }))

  if (!verification) {
    return {
      passed:
        requestedIds.size > 0 &&
        files.length === confirmed.length &&
        [...requestedIds].every((id) => confirmedGroups.has(id)),
      evidenceIds: [...confirmedGroups],
      confirmedEvidenceIds,
      files: confirmedFiles,
      remaining: [],
      verification: undefined,
    }
  }

  const accepted: GoalVerification['accepted'] = []
  const remaining: string[] = []

  for (const check of verification.checks) {
    const name = check.artifact_name
    const matching = confirmed
      .filter((item) => item.fileName === name)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    const previous = verification.accepted.find((entry) => entry.name === name)
    const retained = previous && matching.find((file) => file.groupId.toHexString() === previous.groupId)
    const retainedMatches =
      retained &&
      provider &&
      (check.exact_text === undefined || (await matchesText(provider, retained, check.exact_text)))
    const file = retainedMatches ? retained : matching[0]

    if (
      file &&
      provider &&
      (retainedMatches || check.exact_text === undefined || (await matchesText(provider, file, check.exact_text)))
    ) {
      accepted.push({ name, groupId: file.groupId.toHexString() })
    } else {
      remaining.push(
        `${check.title}: ${name} ${file ? 'does not match the required text' : 'is missing'}.`,
      )
    }
  }

  return {
    passed: remaining.length === 0,
    evidenceIds: [...new Set(accepted.map((entry) => entry.groupId))],
    confirmedEvidenceIds,
    files: confirmedFiles,
    remaining,
    verification: { ...verification, attemptsUsed: verification.attemptsUsed + 1, accepted },
  }
}

function objectRef(file: FileTransferItem) {
  return { bucket: file.bucket, region: file.region, key: file.objectKey }
}

async function matchesText(provider: StorageProvider, file: FileTransferItem, expected: string) {
  const size = file.actualSize ?? 0

  if (size <= 0 || size > 65_536) return false
  const object = await provider.openDownload(objectRef(file), undefined, AbortSignal.timeout(10_000))
  const reader = object.body.getReader()
  const bytes = new Uint8Array(size)
  let offset = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()

      if (done) break
      if (offset + value.byteLength > size) return false
      bytes.set(value, offset)
      offset += value.byteLength
    }
    const normalize = (text: string) => text.replaceAll('\r\n', '\n').replace(/\n$/u, '')

    return (
      offset === size &&
      normalize(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) === normalize(expected)
    )
  } catch {
    return null
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}
