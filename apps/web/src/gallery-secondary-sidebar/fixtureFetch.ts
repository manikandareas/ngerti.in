import { sessionGoals, routines } from './sampleRoutines.ts'
import { USER, iso, TASK } from './sampleTeam.ts'
import { workspace, chatStore, base } from './sampleChats.ts'

const savedFiles = new Map<string, string>()

export function installFixtureFetch() {
  const originalFetch = window.fetch.bind(window)

  window.fetch = async (input, init) => {
    const raw = typeof input === 'string' || input instanceof URL ? String(input) : input.url
    const url = new URL(raw, location.href)

    if (url.origin === location.origin && !url.pathname.startsWith('/_workspace'))
      return originalFetch(input, init)
    const path = url.pathname.replace(/^\/_workspace/, '')
    const method = init?.method ?? 'GET'
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {}
    const json = (data: unknown) => Response.json(data)
    const goal = /^\/agent\/conversations\/([^/]+)\/goals(?:\/([^/]+))?(?:\/coordinator)?$/.exec(
      path,
    )

    if (goal) {
      const list = sessionGoals(goal[1]!)

      if (goal[2] && method === 'PATCH') {
        const row = list.find((g) => g.id === goal[2])

        if (row)
          Object.assign(row, {
            ...body,
            ...(body.coordinator_id ? { coordinatorId: body.coordinator_id } : {}),
            revision: row.revision + 1,
          })

        return json(row ?? {})
      }

      return json({ goals: list, canManage: true })
    }
    if (path === '/agent/triggers' && method === 'POST') {
      const row = {
        ...body,
        id: crypto.randomUUID(),
        userId: USER.id,
        canManage: true,
        enabled: true,
        createdAt: iso(),
        updatedAt: iso(),
        nextRunAt: iso(-10),
      }

      routines(body.targetSessionId).push(row)

      return json(row)
    }
    if (path.endsWith('/test-fire')) return json({ ok: true })
    if (path.endsWith('/project-1/checkouts'))
      return json({
        canWorktree: true,
        refs: ['main', 'feature/release'],
        worktrees: [
          { path: '/workspaces/studio/website-review', branch: 'review', unavailable: false },
        ],
      })
    if (path === '/agent/projects/project-1')
      return json({
        id: 'project-1',
        name: 'Website',
        rootPath: workspace.path,
        computer: workspace.computer,
        settings: {
          actions: [
            { id: 'check', name: 'Build preview', command: 'pnpm build' },
            { id: 'check-tests', name: 'Run checks', command: 'pnpm test' },
          ],
        },
        repositoryRoot: workspace.path,
        revision: 1,
      })
    if (path.includes('/project-workspace/')) {
      const endpoint = path.split('/project-workspace/')[1]

      if (endpoint === 'fork') {
        const sessionId = body.forkSessionId

        chatStore.conversations.push({
          ...base(sessionId, 'Fork of release review'),
          workspace,
          parentSessionId: TASK,
        })

        return json({ sessionId, workspace, context: 'portable' })
      }
      if (endpoint === 'repositories')
        return json({
          repositories: [
            {
              relativePath: '.',
              path: workspace.path,
              branch: 'feature/release',
              baseCommit: 'main',
            },
          ],
          shared: true,
        })
      if (endpoint === 'retention')
        return json({ managed: false, state: 'ready', repositories: [], canPreview: false })
      if (endpoint === 'operation' || endpoint === 'pending-operation') return json(null)
      if (endpoint === 'files')
        return json({
          entries: url.searchParams.get('path')
            ? [{ name: 'index.ts', kind: 'file' }]
            : [
                { name: 'src', kind: 'directory' },
                { name: 'README.md', kind: 'file' },
                { name: 'release-report.md', kind: 'file' },
              ],
          truncated: false,
        })
      if (endpoint === 'search')
        return json({ entries: [{ path: 'README.md', kind: 'file' }], truncated: false })
      if (endpoint === 'file') {
        if (method === 'POST') {
          savedFiles.set(body.path, body.text)

          return json({ revision: 'demo-2', size: body.text.length })
        }

        return json({
          size: 218,
          revision: 'demo-1',
          binary: false,
          editable: true,
          text:
            savedFiles.get(url.searchParams.get('path') ?? '') ??
            '# Studio release\n\nReady for review.\n',
        })
      }
      if (endpoint === 'git')
        return json(
          method === 'POST'
            ? { ok: true, operationId: 'demo-op' }
            : {
                available: true,
                branch: 'feature/release',
                refs: ['refs/heads/main', 'refs/heads/feature/release'],
                remotes: ['origin'],
                truncated: false,
                files: [{ path: 'src/index.ts', index: 'M', worktree: ' ' }],
                history: [
                  { commit: 'ab123456789', time: iso(30), title: 'Update responsive navigation' },
                ],
              },
        )
      if (endpoint === 'runs') return json([])
      if (endpoint === 'diff')
        return json({
          files: [{ path: 'src/index.ts', status: 'M', added: 12, removed: 3 }],
          patch: 'diff --git a/src/index.ts b/src/index.ts\n@@ -1 +1 @@\n-old\n+new',
          truncated: false,
        })
      if (endpoint === 'pulls')
        return json({
          head: 'feature/release',
          commit: 'ab123456789',
          dirty: true,
          truncated: false,
          remotes: [
            {
              name: 'origin',
              fetch: 'https://example.invalid/studio/website.git',
              push: 'https://example.invalid/studio/website.git',
            },
          ],
          installations: [{ id: 1, label: 'Studio GitHub' }],
          operations: [],
        })
      if (endpoint === 'action')
        return json({
          status: 'succeeded',
          exitCode: 0,
          output: 'Build completed successfully.',
          truncated: false,
        })
      if (endpoint === 'pulls/lookup')
        return json({
          target: {
            headRepo: 'studio/website',
            baseRepo: 'studio/website',
            head: 'feature/release',
            headCommit: 'ab123456789',
          },
          defaultBranch: 'main',
          remoteHead: 'ab123456789',
          pushed: true,
          baseWritable: true,
          dirty: false,
          truncated: false,
          pulls: [
            {
              number: 42,
              title: 'Improve responsive navigation',
              state: 'open',
              draft: true,
              base: 'main',
              headCommit: 'ab123456789',
              url: 'https://example.invalid/pull/42',
              createdAt: iso(30),
            },
          ],
        })
      if (endpoint?.includes('actions')) return json([])
    }

    return Response.json(
      { error: { code: 'gallery_only', message: 'This action is not connected in the gallery.' } },
      { status: 404 },
    )
  }
}
