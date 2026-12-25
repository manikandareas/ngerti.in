import { z } from 'zod'

import { agentDevices } from '@/lib/agent/devices/device-record'
import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { stale, unavailable } from '@/lib/entitlements/scope'
import { managedRuntime } from '@/lib/managed-ai/catalog'

import { authorizedHost } from '../device-access'

import { exportIsLive } from './store'

import type { ExportRecord } from './store'
import type { Seat } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

type Target = { computerId: string; generation: number }
const CHUNK = 480 * 1024
const documentPath = z
  .string()
  .min(1)
  .max(480)
  .refine((path) => {
    const parts = path.split('/')

    return (
      parts.length <= 7 &&
      parts.every(
        (name) =>
          name.length <= 100 &&
          name.length > 0 &&
          !name.startsWith('.') &&
          !/[\\:*?"<>|\p{Cc}]/u.test(name) &&
          !/[. ]$/.test(name),
      ) &&
      /\.(?:csv|tsv|txt|md|pdf|docx|xlsx|pptx|odt|ods|odp|png|jpe?g|webp|gif)$/i.test(path)
    )
  })
const document = z
  .object({
    path: documentPath,
    size: z
      .number()
      .int()
      .nonnegative()
      .max(24 * 1024 * 1024),
    tag: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict()
const manifest = z
  .object({
    files: z.array(document).max(256),
    omitted: z.number().int().nonnegative().max(2000),
  })
  .strict()
const chunk = z
  .object({
    data: z
      .string()
      .max(655360)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/),
  })
  .strict()

export async function exportHost(tx: Transaction, seat: Seat, target: Target) {
  const { teamId, userId, joinedAt } = seat
  const { computerId: _id, generation } = target
  const opts = { session: tx.session }
  const row = await cloudStore().allocations.findOne(
    {
      _id,
      teamId,
      userId,
      joinedAt,
      generation,
      live: true,
      desired: 'running',
      state: 'ready',
      idleUntil: { $gt: tx.now },
      joinedAtProvider: { $exists: true },
    },
    opts,
  )

  if (!row) throw unavailable()
  const device = await agentDevices().findOne(
    {
      userId,
      deviceId: row.deviceId,
      'box.teamId': teamId,
      'box.managed.allocationId': _id,
      'box.managed.generation': generation,
      credentialIssuedAt: row.joinedAtProvider,
    },
    opts,
  )

  if (!device || !(await authorizedHost(tx, device, false))) throw unavailable()

  return managedRuntime(row)
}

// Never route an export through a supplier file API. A disappearing or paused
// tunnel ends the download without waking the machine or extending its timer.
async function request(seat: Seat, target: Target, input: object) {
  const runtime = await cloudTransaction((tx) => exportHost(tx, seat, target))
  const { readLocalFile } = await import('@/lib/claude-code-preview/runtime-file')
  const raw = await readLocalFile(seat.teamId, seat.userId, runtime, JSON.stringify(input), 10_000)

  try {
    return JSON.parse(raw) as unknown
  } catch {
    throw unavailable()
  }
}

export async function planWorkspace(seat: Seat, target: Target) {
  const data = manifest.safeParse(await request(seat, target, { action: 'exportIndex' }))

  if (!data.success) throw unavailable()
  const { files, omitted } = data.data
  const bytes = files.reduce((sum, file) => sum + file.size, 0)

  if (bytes > 64 * 1024 * 1024 || new Set(files.map((file) => file.path)).size !== files.length)
    throw unavailable()

  return {
    files,
    bytes,
    omitted: { conversations: 0, files: omitted },
    workspace: {
      computerId: target.computerId,
      generation: target.generation,
      manifest: digest(data.data),
    },
  }
}

export async function preparedWorkspace(record: ExportRecord) {
  if (!record.workspace) throw unavailable()
  const plan = await planWorkspace(record, record.workspace)

  if (plan.workspace.manifest !== record.workspace.manifest) throw stale()

  return plan
}

export async function* workspaceBytes(
  record: ExportRecord,
  file: z.infer<typeof document>,
  signal: AbortSignal,
) {
  if (!record.workspace) throw unavailable()
  for (let size = 0; size < file.size; size += CHUNK) {
    signal.throwIfAborted()
    if (!(await exportIsLive(record))) throw unavailable()
    const result = chunk.safeParse(
      await request(record, record.workspace, {
        action: 'exportChunk',
        path: file.path,
        size,
        sha256: file.tag,
      }),
    )

    if (!result.success) throw unavailable()
    const bytes = Buffer.from(result.data.data, 'base64')

    if (bytes.length !== Math.min(file.size - size, CHUNK)) throw unavailable()
    signal.throwIfAborted()
    if (!(await exportIsLive(record))) throw unavailable()
    yield bytes
  }
}
