import { createHash } from 'node:crypto'
import { getInstallation } from '@/lib/byos/github'
import { AppError } from '@/lib/errors'
import type { ProjectScope } from './host'
import type { SessionResource } from '../session-resources'

export const githubActor = (scope: ProjectScope, sessionId: string) => ({
  userId: scope.ownerId,
  teamId: scope.teamId,
  sessionId,
})
export function observedRevision(
  resource: Pick<
    SessionResource,
    'kind' | 'headCommit' | 'state' | 'draft' | 'providerUpdatedAt' | 'health'
  >,
) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        resource.state,
        resource.headCommit,
        resource.draft,
        resource.health,
        resource.providerUpdatedAt,
      ]),
    )
    .digest('hex')
}
export async function githubCapabilities(id: number) {
  const info = await getInstallation(id).catch(() => null)

  if (!info || info.id !== id || info.suspendedAt)
    throw new AppError(
      409,
      'project_github_unavailable',
      'The selected GitHub installation is unavailable.',
    )
  const read = (key: string) => ['read', 'write', 'admin'].includes(info.permissions[key] ?? '')
  const write = (key: string) => ['write', 'admin'].includes(info.permissions[key] ?? '')

  return {
    pulls: read('pull_requests'),
    issues: read('issues'),
    review: write('pull_requests'),
    checks: read('checks'),
    statuses: read('statuses'),
    actions: read('actions'),
    retry: write('actions'),
    merge: write('contents'),
    update: write('pull_requests') && write('contents'),
    watch: read('pull_requests') || read('issues'),
    issueComments: write('issues'),
    webhooks: info.events.filter((event) =>
      [
        'issues',
        'issue_comment',
        'pull_request',
        'pull_request_review',
        'check_suite',
        'status',
      ].includes(event),
    ),
  }
}
