// Commit, push and open a pull request for a Task, safely again after a failure or a restart.
import { randomUUID } from 'expo-crypto'
import Storage from 'expo-sqlite/kv-store'

import { ApiError } from '../../api/client'
import { servers } from '../../api/servers'

import { checkout, forTask, lookup, selection, ShipError, verifyInput } from './ship-checkout'

import type { Destination, ShipDeps, ShipInput, Task } from './ship-checkout'
import type { PullCreate } from '../../../../web/src/lib/workspacePullApi'

export { branchOf, destination, ShipError, workspacePath } from './ship-checkout'
export type { GitStatus, ShipDeps, ShipInput } from './ship-checkout'
export type ShipStep = 'commit' | 'push' | 'pull'

type GitWrite = { operationId: string } & Record<string, unknown>
type Saved = {
  plan: Destination
  commit?: GitWrite
  push?: GitWrite
  committed: boolean
  head?: string
  pull?: PullCreate
}
type Snapshot = Awaited<ReturnType<typeof checkout>>
type Save = (saved?: Saved) => void
type Receipts = Partial<Record<string, Saved | { plan?: undefined }>>

const keyOf = (server: string) => `ship.${server}`
const read = (server: string): Receipts =>
  JSON.parse(Storage.getItemSync(keyOf(server)) ?? '{}') as Receipts

function restore(task: Task, server: string): Saved | undefined {
  task.check()
  const receipt = read(server)[task.input.sessionId]

  if (!receipt) return undefined
  // A receipt without a verified destination must never acquire a new workspace on retry.
  if (!receipt.plan) throw new ShipError('stale')
  verifyInput(task, receipt.plan)

  return receipt
}

function save(server: string, sessionId: string, saved?: Saved): void {
  const others = Object.entries(read(server)).filter(([name]) => name !== sessionId)
  const all = Object.fromEntries(saved ? [...others, [sessionId, saved]] : others)

  Storage.setItemSync(keyOf(server), JSON.stringify(all))
}

async function preflight(task: Task, { git, plan, source, head }: Snapshot, retry: boolean) {
  if (!source || !head) return
  const { found } = await lookup(task, plan, source, head)

  if (
    found.dirty !== Boolean(git.files.length) ||
    (retry && plan.base && plan.base !== found.defaultBranch)
  )
    throw new ShipError('stale')
  plan.base = found.defaultBranch
}

function prepare({ input }: Task, { git, plan, source, head }: Snapshot): Saved {
  if (!git.files.length) {
    if (!head || source !== plan.branch) throw new ShipError('needs-branch')

    return { plan, committed: true, head }
  }

  return {
    plan,
    committed: false,
    commit: {
      action: 'commit',
      operationId: randomUUID(),
      expectedWorkspace: plan.workspace,
      expectedRevision: plan.revision,
      message: [input.title, input.message?.trim()].filter(Boolean).join('\n\n'),
      all: true,
      newBranch: input.newBranch,
    },
  }
}

const refused = (error: unknown) =>
  error instanceof ApiError &&
  [
    'project_git_changed',
    'project_workspace_changed',
    'project_operation_failed',
    'project_operation_cancelled',
  ].includes(error.code)

/** A lost reply reuses the exact request. The server checks the operation receipt. */
async function commit(task: Task, saved: Saved, persist: Save) {
  try {
    await task.post('git', saved.commit)
  } catch (error) {
    if (refused(error)) persist()
    throw error
  }
  saved.committed = true
  persist(saved)
}

async function publish(task: Task, saved: Saved, now: Snapshot, persist: Save) {
  const { git, plan, head, source } = now

  if (!head || source !== plan.branch || git.files.length) throw new ShipError('stale')
  // Publish can change the tracking refs, so pin the commit as well as the exact request.
  saved.head = head
  saved.push ??= {
    action: git.branch.includes('...') ? 'push' : 'publish',
    operationId: randomUUID(),
    expectedWorkspace: plan.workspace,
    expectedRevision: git.revision,
    remote: plan.remote,
  }
  persist(saved)
  try {
    await task.post('git', saved.push)
  } catch (error) {
    if (refused(error)) {
      delete saved.push
      persist(saved)
    }
    throw error
  }
  delete saved.push
  persist(saved)
}

async function openPull(task: Task, saved: Saved, persist: Save): Promise<string> {
  const { plan, head } = saved
  const { title, message, draft } = task.input

  if (!saved.pull) {
    if (!head) throw new ShipError('stale')
    const { found, open } = await lookup(task, plan, plan.branch, head)

    if ((plan.base && plan.base !== found.defaultBranch) || found.dirty)
      throw new ShipError('stale')
    if (!found.pushed) throw new ShipError('partly', 'project_pr_not_pushed')
    if (open) return open.url
    saved.pull = {
      ...selection(plan),
      expected: found.target,
      operationId: randomUUID(),
      base: found.defaultBranch,
      title,
      body: message?.trim() ?? '',
      draft,
    }
    persist(saved)
  }
  try {
    const made = await task.post<{ pull: { url: string } }>('pulls/create', saved.pull)

    return made.pull.url
  } catch (error) {
    // An unknown outcome must only check the same id and payload next time.
    if (error instanceof ApiError && error.status < 500 && error.code !== 'project_pr_unknown') {
      delete saved.pull
      persist(saved)
    }
    throw error
  }
}

function failure(error: unknown, committed: boolean) {
  const code = error instanceof ApiError ? error.code : ''

  if (
    ['project_git_changed', 'project_workspace_changed', 'project_pr_target_changed'].includes(code)
  )
    return new ShipError('stale')
  if (
    ['credential_not_selected', 'project_github_unavailable', 'project_github_permission'].includes(
      code,
    )
  )
    return committed ? new ShipError('partly', 'no-github') : new ShipError('setup', 'no-github')
  if (error instanceof ShipError) {
    if (committed && error.code === 'setup')
      return new ShipError('partly', error.need ?? 'http_error')

    return error
  }

  return committed ? new ShipError('partly', code || 'http_error') : error
}

async function run(
  task: Task,
  server: string,
  onStep: (step: ShipStep) => void,
): Promise<{ url?: string }> {
  const id = task.input.sessionId
  const persist: Save = (next) => {
    task.check()
    save(server, id, next)
  }

  let saved = restore(task, server)

  try {
    if (!saved?.committed) onStep('commit')
    let now = await checkout(task, saved?.plan, saved?.head)

    if (!saved?.pull) await preflight(task, now, Boolean(saved))
    if (!saved) {
      saved = prepare(task, now)
      // Persist before the request so an interrupted reply cannot duplicate the commit.
      persist(saved)
    }
    if (!saved.committed) {
      await commit(task, saved, persist)
      now = await checkout(task, saved.plan)
    }
    if (!saved.pull) {
      onStep('push')
      await publish(task, saved, now, persist)
    }
    onStep('pull')
    const url = await openPull(task, saved, persist)

    persist()

    return { url }
  } catch (error) {
    throw failure(error, saved?.committed ?? false)
  }
}

type InFlight = { request: string; result: Promise<{ url?: string }> }
const running = new Map<string, InFlight>()

export function ship(
  deps: ShipDeps,
  input: ShipInput,
  onStep: (step: ShipStep) => void,
): Promise<{ url?: string }> {
  const task = forTask(deps, input)
  const key = `${deps.server.id} ${input.sessionId}`
  const request = JSON.stringify([task.scope, input])
  const current = running.get(key)

  if (current)
    return current.request === request ? current.result : Promise.reject(new ShipError('stale'))
  const result = run(task, deps.server.id, onStep).finally(() => running.delete(key))

  running.set(key, { request, result })

  return result
}

servers.onRemove((server) => Storage.removeItemSync(keyOf(server)))
