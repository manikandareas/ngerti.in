import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { loadGroup } from '@/lib/file-transfer/service-shared'
import { getStorageProvider } from '@/lib/storage'
import { fileTransferItems } from '@/models'

import { readSkillZip } from '../bot-import/archive'
import { agentMessages } from '../db/shared'
import { readBoundedBody } from '../inbound-files'

import { discoverSkills } from './github/discover'
import { fetchRepoArchive, GITHUB_SKILL_LIMITS } from './github/install'
import { githubSourceLabel, parseGithubSource } from './github/source'

import type { GithubSkillSource } from './github/source'

export type ImportTask = { teamId: string; userId: string; sessionId: string }
export type ImportSource =
  | { kind: 'zip'; groupId: string; fileName: string }
  | { kind: 'github'; repo: GithubSkillSource; commitSha: string }

type Upload = { type?: string; groupId?: string; files?: { fileName: string }[] }

// The model sees the attachment's name on the runtime, never an object key or a signed URL.
async function taskZip(task: ImportTask, fileName: string, groupId?: string) {
  const match = {
    type: 'transfer-upload',
    'files.fileName': fileName,
    ...(groupId ? { groupId } : {}),
  }
  const message = await agentMessages().findOne(
    {
      sessionId: task.sessionId,
      userId: task.userId,
      role: 'user',
      $or: [
        { parts: { $elemMatch: match } },
        {
          parts: {
            $elemMatch: {
              type: 'data-attachment',
              'data.type': match.type,
              'data.files.fileName': fileName,
              ...(groupId ? { 'data.groupId': groupId } : {}),
            },
          },
        },
      ],
    },
    { projection: { parts: 1 }, sort: { index: -1 } },
  )

  for (const raw of message?.parts ?? []) {
    const part = raw as (Upload & { data?: Upload }) | null
    const upload = part?.type === 'data-attachment' ? part.data : part

    if (
      upload?.type === 'transfer-upload' &&
      upload.groupId &&
      (!groupId || groupId === upload.groupId) &&
      upload.files?.some((file) => file.fileName === fileName)
    )
      return { kind: 'zip' as const, groupId: upload.groupId, fileName }
  }
  throw new AppError(404, 'skill_attachment_missing', 'Attach the skill ZIP to this task first.')
}

async function readUpload(task: ImportTask, source: Extract<ImportSource, { kind: 'zip' }>) {
  const teamId = new ObjectId(task.teamId)
  const group = await loadGroup({ ...task, teamId }, source.groupId)

  if (
    group.direction !== 'upload' ||
    group.userId !== task.userId ||
    (group.sessionId && group.sessionId !== task.sessionId)
  )
    throw new AppError(403, 'invalid_skill_attachment', 'Use your own ZIP attachment in this task.')
  const files = await fileTransferItems()
    .find({
      groupId: group._id,
      teamId,
      status: 'ready',
      fileName: source.fileName,
    })
    .limit(2)
    .toArray()
  const file = files[0]

  if (!file || files.length !== 1 || file.expiresAt <= new Date())
    throw new AppError(400, 'invalid_skill_attachment', 'Reattach a single ZIP with this name.')
  const limit = GITHUB_SKILL_LIMITS.bytes

  if (!file.actualSize || file.actualSize > limit)
    throw new AppError(413, 'invalid_skill_size', 'Upload a nonempty ZIP up to 25 MB.')
  const object = await getStorageProvider(task.teamId).openDownload(
    { bucket: file.bucket, region: file.region, key: file.objectKey },
    undefined,
    AbortSignal.timeout(30_000),
  )
  const bytes = await readBoundedBody(new Response(object.body), limit)

  if (bytes?.byteLength !== file.actualSize)
    throw new AppError(409, 'skill_attachment_changed', 'The uploaded file has changed.')
  try {
    return readSkillZip(bytes, GITHUB_SKILL_LIMITS)
  } catch {
    throw new AppError(
      422,
      'invalid_skill_zip',
      'Invalid or unsafe ZIP. Check paths, file types, and size limits.',
    )
  }
}

function parseSource(input: string) {
  if (/\.zip$/i.test(input)) return { kind: 'zip' as const, fileName: input, groupId: undefined }

  return { kind: 'github' as const, repo: parseGithubSource(input), commitSha: null }
}

export async function readImportSource(task: ImportTask, input: string | ImportSource) {
  const location = typeof input === 'string' ? parseSource(input) : input

  if (location.kind === 'zip') {
    const source = await taskZip(task, location.fileName, location.groupId)

    return {
      source,
      label: source.fileName,
      skills: discoverSkills(await readUpload(task, source), null),
    }
  }
  const { repo, commitSha: pinned } = location
  const archive = await fetchRepoArchive(repo, pinned ?? repo.ref)

  if (pinned && archive.commitSha !== pinned)
    throw new AppError(409, 'source_changed', 'The GitHub commit no longer matches the review.')
  const source = { kind: 'github' as const, repo, commitSha: archive.commitSha }

  return {
    source,
    label: `${githubSourceLabel(repo)} · ${archive.commitSha.slice(0, 7)}`,
    skills: discoverSkills(archive.files, repo.subpath),
  }
}
