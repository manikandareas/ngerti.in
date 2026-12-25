// Commit, push and open a pull request for a Task, safely again after a failure or a restart.
import { randomUUID } from 'expo-crypto'
import Storage from 'expo-sqlite/kv-store'

import { ApiError } from '../../api/client'
import { servers } from '../../api/servers'

import type { Api } from '../../api/client'
import type { Server } from '../../api/servers'
import type { expectedWorkspace } from '../code/groups'

export type ShipDeps = { api: Api; server: Server }
export type ShipInput = {
  sessionId: string
  expectedWorkspace: ReturnType<typeof expectedWorkspace>
  /** The revision the person reviewed, from `useReview`. */
  revision: string
  title: string
  message?: string
  draft: boolean
  /** Commit onto a new branch. Needed when the Task stands on the default branch. */
  newBranch?: string
}
export type ShipStep = 'commit' | 'push' | 'pull'

/** What `GET …/project-workspace/git` answers. `files` are the uncommitted ones. */
export type GitStatus =
  | { available: false }
  | {
      available: true
      revision: string
      branch: string
      files: { path: string }[]
      remotes: string[]
      defaultBranches: { remote: string; branch: string }[]
    }

/**
 * `stale`: the checkout changed since it was read, nothing was committed.
 * `needs-branch`: give `newBranch`, nothing was committed.
 * `partly`: the commit is done and the pull request is not; `need` is the server's error code,
 * `no-remote`, `no-github` or `http_error`, and calling `ship` again goes on from there.
 */
export class ShipError extends Error {
  constructor(
    readonly code: 'stale' | 'needs-branch' | 'partly',
    readonly need?: string,
  ) {
    super(need ? `${code}: ${need}` : code)
    this.name = 'ShipError'
  }
}

type Commit = { operationId: string } & Record<string, unknown>
type Saved = { commit?: Commit; committed?: boolean; pull?: Record<string, unknown> }
type Target = { target: { head: string }; defaultBranch: string; pulls: Pull[] }
type Pull = { url: string; state: string; base: string }

const keyOf = (server: string) => `ship.${server}`
const read = (server: string): Record<string, Saved> =>
  JSON.parse(Storage.getItemSync(keyOf(server)) ?? '{}') as Record<string, Saved>

function save(server: string, sessionId: string, saved: Saved | undefined): void {
  const others = Object.entries(read(server)).filter(([name]) => name !== sessionId)
  const all = Object.fromEntries(saved ? [...others, [sessionId, saved]] : others)

  Storage.setItemSync(keyOf(server), JSON.stringify(all))
}

export const workspacePath = (sessionId: string, teamId: string, rest: string) =>
  `/agent/conversations/${encodeURIComponent(sessionId)}/project-workspace/${rest}?teamId=${encodeURIComponent(teamId)}`

/** The branch out of git's `## main...origin/main [ahead 1]`, or `undefined` when detached. */
export function branchOf(line: string): string | undefined {
  if (line.startsWith('HEAD (')) return undefined

  return line.replace(/^No commits yet on /, '').split('...')[0]
}

const remoteOf = (remotes: readonly string[]) =>
  remotes.includes('origin') ? 'origin' : remotes[0]

async function status({ api, server }: ShipDeps, sessionId: string) {
  const found = await api.get<GitStatus>(workspacePath(sessionId, server.teamId, 'git'))

  if (!found.available) throw new ApiError(409, 'project_git_unavailable', 'Git is unavailable.')

  return found
}

/** The body of a new commit, or `undefined` when there is nothing left to commit. */
async function prepare(deps: ShipDeps, input: ShipInput): Promise<Commit | undefined> {
  const now = await status(deps, input.sessionId)

  if (now.revision !== input.revision) throw new ShipError('stale')
  const branch = input.newBranch ?? branchOf(now.branch)
  const main = now.defaultBranches.find(({ remote }) => remote === remoteOf(now.remotes))?.branch

  // A push from here would change the default branch itself.
  if (!branch || (main ? branch === main : branch === 'main' || branch === 'master'))
    throw new ShipError('needs-branch')
  // The Bot may have committed everything itself.
  if (!now.files.length && !input.newBranch) return undefined

  return {
    action: 'commit',
    operationId: randomUUID(),
    expectedWorkspace: input.expectedWorkspace,
    expectedRevision: now.revision,
    message: [input.title, input.message?.trim()].filter(Boolean).join('\n\n'),
    all: true,
    newBranch: input.newBranch,
  }
}

/** Leaves `saved.committed` true, or throws. The saved body is resent, so it commits once. */
async function commit(deps: ShipDeps, input: ShipInput, saved: Saved): Promise<void> {
  const { api, server } = deps

  if (!saved.commit) {
    saved.commit = await prepare(deps, input)
    if (!saved.commit) {
      saved.committed = true

      return save(server.id, input.sessionId, saved)
    }
    // Before the request: a reply that never arrives must not lead to a second commit.
    save(server.id, input.sessionId, saved)
  }
  try {
    await api.send('POST', workspacePath(input.sessionId, server.teamId, 'git'), saved.commit)
  } catch (error) {
    const code = error instanceof ApiError ? error.code : ''

    // Only these say for certain that nothing was committed. The id is spent.
    if (
      ['project_git_changed', 'project_operation_failed', 'project_operation_cancelled'].includes(
        code,
      )
    )
      save(server.id, input.sessionId, undefined)
    if (code === 'project_git_changed') throw new ShipError('stale')
    throw error
  }
  saved.committed = true
  save(server.id, input.sessionId, saved)
}

async function push(deps: ShipDeps, input: ShipInput): Promise<string> {
  const { api, server } = deps
  const now = await status(deps, input.sessionId)
  const remote = remoteOf(now.remotes)

  if (!remote) throw new ShipError('partly', 'no-remote')
  await api.send('POST', workspacePath(input.sessionId, server.teamId, 'git'), {
    // A push repeated is harmless, and its revision moves, so each try has its own id.
    action: now.branch.includes('...') ? 'push' : 'publish',
    operationId: randomUUID(),
    expectedWorkspace: input.expectedWorkspace,
    expectedRevision: now.revision,
    remote,
  })

  return remote
}

async function openPull(
  { api, server }: ShipDeps,
  input: ShipInput,
  saved: Saved,
  remote: string,
): Promise<string> {
  const path = (rest: string) => workspacePath(input.sessionId, server.teamId, rest)

  if (!saved.pull) {
    const { installations } = await api.get<{ installations: { id: number }[] }>(path('pulls'))
    // shortcut: the first GitHub connection and one remote for head and base; a fork with an
    // `upstream` needs a choice, on the web for now.
    const selection = {
      headRemote: remote,
      baseRemote: remote,
      installationId: installations[0]?.id,
    }

    if (!selection.installationId) throw new ShipError('partly', 'no-github')
    const found = await api.send<Target>('POST', path('pulls/lookup'), selection)
    const open = found.pulls.find(
      ({ state, base }) => state === 'open' && base === found.defaultBranch,
    )

    if (open) return open.url
    saved.pull = {
      ...selection,
      expected: found.target,
      operationId: randomUUID(),
      base: found.defaultBranch,
      title: input.title,
      body: input.message?.trim() ?? '',
      draft: input.draft,
    }
    save(server.id, input.sessionId, saved)
  }
  try {
    const made = await api.send<{ pull: Pull }>('POST', path('pulls/create'), saved.pull)

    return made.pull.url
  } catch (error) {
    // Unless the outcome is unknown, the next try asks afresh with a new id.
    if (error instanceof ApiError && error.status < 500 && error.code !== 'project_pr_unknown') {
      delete saved.pull
      save(server.id, input.sessionId, saved)
    }
    throw error
  }
}

async function run(
  deps: ShipDeps,
  input: ShipInput,
  onStep: (step: ShipStep) => void,
): Promise<{ url?: string }> {
  const saved = read(deps.server.id)[input.sessionId] ?? {}

  if (!saved.committed) {
    onStep('commit')
    await commit(deps, input, saved)
  }
  try {
    // A pull request already sent is only asked about again.
    let remote = ''

    if (!saved.pull) {
      onStep('push')
      remote = await push(deps, input)
    }
    onStep('pull')
    const url = await openPull(deps, input, saved, remote)

    save(deps.server.id, input.sessionId, undefined)

    return { url }
  } catch (error) {
    if (error instanceof ShipError) throw error
    throw new ShipError('partly', error instanceof ApiError ? error.code : 'http_error')
  }
}

const running = new Map<string, Promise<{ url?: string }>>()

export function ship(
  deps: ShipDeps,
  input: ShipInput,
  onStep: (step: ShipStep) => void,
): Promise<{ url?: string }> {
  const key = `${deps.server.id} ${input.sessionId}`
  const current = running.get(key) ?? run(deps, input, onStep).finally(() => running.delete(key))

  running.set(key, current)

  return current
}

servers.onRemove((server) => Storage.removeItemSync(keyOf(server)))
