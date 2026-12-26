// Read the checkout and its GitHub destination before a Ship operation can write.
import { servers } from '../../api/servers'

import type { WorkspaceBinding } from '../../../../web/src/api/workspace-binding'
import type {
  PullContext,
  PullLookup,
  PullSelection,
} from '../../../../web/src/lib/workspacePullApi'
import type { Api } from '../../api/client'
import type { Server } from '../../api/servers'

export type ShipDeps = { api: Api; server: Server }
export type ShipInput = {
  sessionId: string
  expectedWorkspace: WorkspaceBinding | undefined
  revision: string
  title: string
  message?: string
  draft: boolean
  newBranch?: string
}

type Git = {
  available: true
  revision: string
  branch: string
  files: { path: string }[]
  history: { commit: string }[]
  remotes: string[]
  defaultBranches?: { remote: string; branch: string }[]
}
export type GitStatus = { available: false } | Git

type Setup = 'no-remote' | 'no-github'
/** Setup fails before the first write. A partial operation keeps its original destination. */
export class ShipError extends Error {
  readonly code: 'stale' | 'needs-branch' | 'partly' | 'setup'
  readonly need?: string

  constructor(...args: ['stale' | 'needs-branch'] | ['setup', Setup] | ['partly', string]) {
    super(args.join(': '))
    this.name = 'ShipError'
    this.code = args[0]
    this.need = args[1]
  }
}

export const workspacePath = (sessionId: string, teamId: string, rest: string) =>
  `/agent/conversations/${encodeURIComponent(sessionId)}/project-workspace/${rest}?teamId=${encodeURIComponent(teamId)}`

/** The branch out of git's "main...origin/main [ahead 1]", absent when detached. */
export function branchOf(line: string): string | undefined {
  if (line.startsWith('HEAD (')) return undefined

  return line.replace(/^No commits yet on /, '').split('...')[0] || undefined
}

export function destination(git: Git) {
  const remote = git.remotes.includes('origin') ? 'origin' : git.remotes[0]

  return { remote, base: git.defaultBranches?.find((row) => row.remote === remote)?.branch }
}

const workspaceBindingKey = ({ computer, workspaceId, path }: WorkspaceBinding) =>
  JSON.stringify([computer.ownerId, computer.deviceId, workspaceId, path])

const account = (server: Server) =>
  JSON.stringify([server.id, server.origin, server.user.id, server.teamId])

/** The active session may change while Git on the Computer is answering. */
export function forTask({ api, server }: ShipDeps, input: ShipInput) {
  const scope = account(server)
  const check = () => {
    const current = servers.active()

    if (!current || account(current) !== scope || !servers.signedIn(server.id))
      throw new ShipError('stale')
  }
  const path = (rest: string) => {
    check()

    return workspacePath(input.sessionId, server.teamId, rest)
  }

  return {
    input,
    scope,
    check,
    get: <T>(rest: string) => api.get<T>(path(rest)),
    post: <T>(rest: string, body: unknown) => api.send<T>('POST', path(rest), body),
    async workspace() {
      check()
      const { workspace } = await api.get<{ workspace?: WorkspaceBinding }>(
        `/agent/conversations/${encodeURIComponent(input.sessionId)}`,
        { teamId: server.teamId, messages: 'omit', runtimeState: 'omit' },
      )

      if (!workspace?.computer) throw new ShipError('stale')
      const { path, computer, workspaceId } = workspace

      return {
        path,
        computer: { ownerId: computer.ownerId, deviceId: computer.deviceId },
        workspaceId,
      }
    },
  }
}
export type Task = ReturnType<typeof forTask>
export type Destination = {
  scope: string
  workspace: WorkspaceBinding
  revision: string
  branch: string
  remote: string
  fetch: string
  push: string
  installationId: number
  parent: string | null
  base?: string
}

export function verifyInput({ scope, input }: Task, saved: Destination) {
  if (
    saved.scope !== scope ||
    (input.newBranch && input.newBranch !== saved.branch) ||
    (input.expectedWorkspace &&
      workspaceBindingKey(input.expectedWorkspace) !== workspaceBindingKey(saved.workspace))
  )
    throw new ShipError('stale')
}

function checkBranch(git: Git, branch?: string, saved?: Destination) {
  const { remote, base } = destination(git)

  if (!remote) throw new ShipError('setup', 'no-remote')
  if (saved && saved.remote !== remote) throw new ShipError('stale')
  if (!branch || (base ? branch === base : ['main', 'master'].includes(branch)))
    throw new ShipError('needs-branch')

  return { remote, base, branch }
}

function verifyCommit(git: Git, saved: Destination, confirmedHead?: string) {
  if (branchOf(git.branch) !== saved.branch || git.files.length) throw new ShipError('stale')
  const current = git.history.at(0)?.commit
  const parent = git.history.at(1)?.commit ?? null

  if (!current || (confirmedHead ? current !== confirmedHead : parent !== saved.parent))
    throw new ShipError('stale')
}

function verifyContext(
  git: Git,
  context: PullContext,
  workspace: WorkspaceBinding,
  expected?: WorkspaceBinding,
) {
  if (expected && workspaceBindingKey(expected) !== workspaceBindingKey(workspace))
    throw new ShipError('stale')
  if (
    (branchOf(git.branch) ?? null) !== context.head ||
    (git.history.at(0)?.commit ?? null) !== context.commit ||
    Boolean(git.files.length) !== context.dirty
  )
    throw new ShipError('stale')
}

function githubDestination(context: PullContext, name: string, saved?: Destination) {
  const installationId = saved?.installationId ?? context.installations.at(0)?.id

  if (!installationId || !context.installations.some(({ id }) => id === installationId))
    throw new ShipError('setup', 'no-github')
  const remote = context.remotes.find((row) => row.name === name)
  const fetch = remote?.fetch?.toLowerCase()
  const push = remote?.push?.toLowerCase()

  if (!fetch || !push) throw new ShipError('setup', 'no-remote')
  if (saved && (fetch !== saved.fetch || push !== saved.push)) throw new ShipError('stale')

  return { installationId, fetch, push }
}

/** Check a fresh review, a lost commit reply, or the clean commit being published. */
export async function checkout(task: Task, saved?: Destination, confirmedHead?: string) {
  const git = await task.get<GitStatus>('git')

  if (!git.available) throw new ShipError('stale')
  if (git.revision !== task.input.revision && saved?.revision !== task.input.revision)
    throw new ShipError('stale')
  if (saved && (confirmedHead || git.revision !== saved.revision))
    verifyCommit(git, saved, confirmedHead)
  const source = branchOf(git.branch)
  const choice = checkBranch(git, saved?.branch ?? task.input.newBranch ?? source, saved)
  const [workspace, context] = await Promise.all([task.workspace(), task.get<PullContext>('pulls')])

  verifyContext(git, context, workspace, saved?.workspace ?? task.input.expectedWorkspace)
  const github = githubDestination(context, choice.remote, saved)
  const plan = saved ?? {
    ...choice,
    ...github,
    scope: task.scope,
    workspace,
    revision: git.revision,
    parent: context.commit,
  }

  return { git, plan, head: context.commit, source }
}

export const selection = ({ installationId, remote }: Destination): PullSelection => ({
  installationId,
  headRemote: remote,
  baseRemote: remote,
})

/** The lookup POST reads provider metadata. Only pulls/create can open a pull request. */
export async function lookup(task: Task, plan: Destination, branch: string, commit: string) {
  const found = await task.post<PullLookup>('pulls/lookup', selection(plan))
  const { target, defaultBranch } = found

  if (
    target.head !== branch ||
    target.commit !== commit ||
    target.headRepository.toLowerCase() !== plan.push ||
    target.baseRepository.toLowerCase() !== plan.fetch
  )
    throw new ShipError('stale')
  if (plan.branch === defaultBranch) throw new ShipError('needs-branch')
  const open = found.pulls.find(
    (pull) => pull.state === 'open' && pull.base === defaultBranch && branch === plan.branch,
  )

  if (!found.baseWritable && !open) throw new ShipError('setup', 'no-github')

  return { found, open }
}
