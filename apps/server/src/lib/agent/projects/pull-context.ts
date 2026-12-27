import { contextProgram } from './pull-context-program'
import { hostCommand } from './native-command'
import { hasAsciiControl } from './path-characters'
import { ObjectId } from 'mongodb'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { findGithubInstallation } from '@/lib/byos/account'
import { credentialSource } from '../db'
import { resourceCredentialAllowed } from '../session-resource-lookup'
import { quoteProjectArgument as quote, runProjectCommand } from './host'
import type { AgentConversation } from '../db/shared'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'

export const githubRepository = z
  .string()
  .max(140)
  .regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/)
  .refine((name) => !['.', '..'].includes(name.split('/')[1]!))
export const remoteName = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_./-]*$/)
export const gitCommit = z.string().regex(/^[a-f0-9]{40,64}$/)
export const pullBranch = z
  .string()
  .min(1)
  .max(512)
  .refine(
    (ref) =>
      !ref.startsWith('-') &&
      !hasAsciiControl(ref) &&
      !/[ ~^:?*[\\]/u.test(ref) &&
      !ref.includes('..') &&
      !ref.includes('@{') &&
      !ref.startsWith('refs/'),
  )
const remoteSchema = z.object({
  name: remoteName,
  fetch: githubRepository.nullable(),
  push: githubRepository.nullable(),
})
const checkoutSchema = z.object({
  head: pullBranch.nullable(),
  commit: gitCommit.nullable(),
  dirty: z.boolean(),
  remotes: z.array(remoteSchema).max(64),
  truncated: z.boolean(),
})

export type PullCheckout = z.infer<typeof checkoutSchema>

// Remote URLs may contain credentials. Parse effective fetch/push URLs on the
// Computer and return only verified github.com repository names, never URLs.
export function pullContextCommand(path: string) {
  return hostCommand(
    path,
    `runner=$(command -v node || command -v bun) || exit 1; exec "$runner" -e ${quote(contextProgram)} -- ${quote(path)}`,
    'pullContext',
  )
}
export async function readPullCheckout(scope: ProjectScope, checkout: TaskCheckout) {
  const result = await runProjectCommand(
    scope,
    checkout.computer,
    pullContextCommand(checkout.path),
  )

  if (result.exitCode)
    throw new AppError(
      409,
      'project_git_unavailable',
      'The selected Git checkout could not be read.',
    )
  try {
    return checkoutSchema.parse(JSON.parse(result.stdout))
  } catch {
    throw new AppError(502, 'project_host_invalid', 'The computer returned invalid Git metadata.')
  }
}
export async function pullInstallations(task: AgentConversation) {
  if (!task.teamId) return []
  const { credentialAccess } = await credentialSource(task)
  const ids = (credentialAccess?.githubInstallationIds ?? [])
    .map(Number)
    .filter((id) => Number.isSafeInteger(id) && id > 0)
  const results = await Promise.all(
    [...new Set(ids)].map(async (id) => {
      if (
        !(await resourceCredentialAllowed(task, { provider: 'github', integrationId: String(id) }))
      )
        return null
      const binding = await findGithubInstallation(new ObjectId(task.teamId!), id)

      return binding ? { id, label: binding.accountLogin } : null
    }),
  )

  return results.filter((item) => item !== null)
}
