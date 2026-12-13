import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { getInstallationToken } from '@/lib/byos/github'
import { GITHUB_API, githubFetch } from '@/lib/byos/github-http'
import { resourceCredentialAllowed } from '../session-resource-lookup'
import type { AgentConversation } from '../db/shared'

export async function pullToken(task: AgentConversation, installationId: number) {
  if (
    !(await resourceCredentialAllowed(task, {
      provider: 'github',
      integrationId: String(installationId),
    }))
  )
    throw new AppError(
      403,
      'credential_not_selected',
      'Select an accessible GitHub integration for this Task first.',
    )
  try {
    return (await getInstallationToken(installationId)).token
  } catch {
    throw new AppError(
      409,
      'project_github_unavailable',
      'The selected GitHub integration is unavailable.',
    )
  }
}
function githubError(status: number) {
  return new AppError(
    status === 403 || status === 401 ? 403 : 409,
    'project_github_unavailable',
    `GitHub did not allow or complete this request (${status}). Check the selected integration.`,
  )
}
const headers = (token: string) => ({
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'Content-Type': 'application/json',
})

export async function projectGithubRequest(token: string, path: string, init: RequestInit = {}) {
  return githubFetch(GITHUB_API + path, { ...init, headers: headers(token), redirect: 'error' })
}
export async function projectGithubJson<T>(
  token: string,
  path: string,
  schema: z.ZodType<T>,
  allow404 = false,
) {
  let response: Response

  try {
    response = await projectGithubRequest(token, path)
  } catch {
    throw new AppError(409, 'project_github_unavailable', 'GitHub could not be reached.')
  }
  if (allow404 && response.status === 404) return null
  if (!response.ok) throw githubError(response.status)
  try {
    return schema.parse(await response.json())
  } catch {
    throw new AppError(
      502,
      'project_github_invalid',
      'GitHub returned invalid pull request metadata.',
    )
  }
}

// CI/review status is observational, not a merge eligibility claim. Missing or
// truncated provider responses are labelled rather than interpreted as passing.
export async function optionalJson<T>(token: string, path: string, schema: z.ZodType<T>) {
  try {
    return await projectGithubJson(token, path, schema)
  } catch {
    return null
  }
}
