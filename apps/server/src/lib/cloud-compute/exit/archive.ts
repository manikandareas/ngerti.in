import { Zip, ZipPassThrough } from 'fflate'

import { unavailable } from '@/lib/entitlements/scope'
import { getStorageProvider } from '@/lib/storage'

import { planExport, readConversation } from './scope'
import { exportIsLive } from './store'
import { safeName, uniqueNames, utf8 } from './transcript'
import { preparedWorkspace, workspaceBytes } from './workspace'

import type { ExportPlan, PlannedFile } from './scope'
import type { ExportRecord } from './store'

const CHECK_MS = 1000
const CHECK_BYTES = 1024 * 1024

function about({ scope, files, omitted }: ExportPlan) {
  return `${JSON.stringify(
    {
      version: 1,
      exportedAt: new Date().toISOString(),
      conversations: scope.conversations.length,
      files: files.length,
      omitted,
      notIncluded: [
        'Files that exist only on the Computer',
        'Shared conversations and files',
        'Expired attachments',
        'Sign-ins, tokens and system configuration',
      ],
    },
    null,
    2,
  )}\n`
}

function filePath({ item }: PlannedFile) {
  const parts = (item.relPath ?? item.fileName)
    .split(/[\\/]/)
    .filter((part) => /[^.\s]/.test(part) && !/^[a-z]:$/i.test(part))
    .map((part) => safeName(part, 'file'))

  return `files/${parts.join('/') || 'file'}`
}

async function* storedBytes(file: PlannedFile, teamId: string, signal: AbortSignal) {
  const { bucket, region, objectKey: key } = file.item
  const object = await getStorageProvider(teamId).openDownload(
    { bucket, region, key },
    undefined,
    signal,
  )
  const reader = object.body.getReader()
  let read = 0

  try {
    for (;;) {
      const { done, value } = await reader.read()

      if (done) break
      read += value.byteLength
      if (read > file.size) throw new Error('A stored file exceeded its recorded size')
      yield value
    }
  } finally {
    await reader.cancel().catch(() => null)
  }
  if (read !== file.size) throw new Error('A stored file was incomplete')
}

type Plan = ExportPlan | Awaited<ReturnType<typeof preparedWorkspace>>

async function* archive(plan: Plan, record: ExportRecord, signal: AbortSignal) {
  const output: Uint8Array[] = []
  const name = uniqueNames()
  const zip = new Zip((error, bytes) => {
    if (error) throw error
    output.push(bytes)
  })

  function add(path: string) {
    const entry = new ZipPassThrough(name(path))

    zip.add(entry)

    return entry
  }

  async function finish() {
    // A short export can finish inside the periodic access check window.
    // Recheck before publishing the directory that completes the ZIP.
    if (!(await exportIsLive(record))) throw unavailable()
    signal.throwIfAborted()
    zip.end()
  }

  if ('workspace' in plan) {
    const metadata = {
      version: 1,
      exportedAt: new Date().toISOString(),
      scope: 'private_workspace',
      files: plan.files.length,
      bytes: plan.bytes,
      omitted: plan.omitted,
    }

    add('export.json').push(utf8(JSON.stringify(metadata, null, 2)), true)
    yield* output.splice(0)
    for (const file of plan.files) {
      const path = file.path
        .split('/')
        .map((part) => safeName(part, 'file'))
        .join('/')
      const entry = add(`workspace/${path}`)

      for await (const bytes of workspaceBytes(record, file, signal)) {
        entry.push(bytes)
        yield* output.splice(0)
      }
      entry.push(new Uint8Array(), true)
      yield* output.splice(0)
    }
    await finish()
    yield* output.splice(0)

    return
  }
  add('export.json').push(utf8(about(plan)), true)
  for (const conversation of plan.scope.conversations) {
    signal.throwIfAborted()
    const content = await readConversation(conversation, plan.scope, Infinity)

    for (const { name: path, data } of content?.entries ?? []) add(path).push(data, true)
    yield* output.splice(0)
  }
  for (const file of plan.files) {
    const entry = add(filePath(file))

    for await (const chunk of storedBytes(file, record.teamId, signal)) {
      entry.push(chunk)
      yield* output.splice(0)
    }
    entry.push(new Uint8Array(), true)
    yield* output.splice(0)
  }
  await finish()
  yield* output.splice(0)
}

function guard(record: ExportRecord) {
  let nextCheck = 0
  let unchecked = 0

  return async (bytes: number) => {
    unchecked += bytes
    if (Date.now() < nextCheck && unchecked <= CHECK_BYTES) return
    nextCheck = Date.now() + CHECK_MS
    unchecked = 0
    if (!(await exportIsLive(record))) throw unavailable()
  }
}

/** Streams the ZIP and stops as soon as the export is revoked or expires. */
export async function openExport(record: ExportRecord, requestSignal: AbortSignal) {
  if (!(await exportIsLive(record))) throw unavailable()
  const plan = record.workspace ? await preparedWorkspace(record) : await planExport(record)
  const abort = new AbortController()
  const signal = AbortSignal.any([
    abort.signal,
    requestSignal,
    AbortSignal.timeout(Math.max(1, record.expiresAt.getTime() - Date.now())),
  ])
  const chunks = archive(plan, record, signal)
  const check = guard(record)

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      signal.throwIfAborted()
      const { done, value } = await chunks.next()

      if (done) {
        controller.close()

        return
      }
      try {
        await check(value.byteLength)
      } catch (error) {
        abort.abort()
        await chunks.return().catch(() => null)
        throw error
      }
      controller.enqueue(value)
    },
    async cancel() {
      abort.abort()
      await chunks.return().catch(() => null)
    },
  })
}
