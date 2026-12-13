import assert from 'node:assert/strict'
import { test } from 'node:test'

import { clearWorkspaceAuditDownloads, workspaceAudit } from './workspace-audit.ts'

test('the audit renderer preserves scopes and hands the server ZIP to the browser', async () => {
  const formerFetch = globalThis.fetch
  const formerDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const downloads: string[] = []
  const links = {
    href: '',
    download: '',
    click() {
      downloads.push(this.download)
    },
    remove() {},
  }

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => links, body: { append() {} } },
  })
  const paths: URL[] = []

  globalThis.fetch = (async (input, options) => {
    const url = new URL(String(input), 'https://fixture.example')

    paths.push(url)
    assert.equal(new Headers(options?.headers).get('x-ngertiin-client'), 'workspace')
    if (!url.pathname.endsWith('/export')) return Response.json({})

    return new Response('zip', {
      headers: {
        'Content-Type': 'application/zip',
        'X-Audit-Session-Count': '1',
        'X-Audit-Event-Count': '2',
        'X-Audit-File-Count': '7',
      },
    })
  }) as typeof fetch
  try {
    const scope = { teamId: 'team', scope: 'team' as const }

    await workspaceAudit.agentListJournalConversations({ ...scope, cursor: 'ts~id' })
    await workspaceAudit.agentListJournalEvents({ ...scope, mutationsOnly: true })
    await workspaceAudit.agentGetJournal('session', scope.teamId)
    const result = await workspaceAudit.agentExportJournal({ ...scope, sessionIds: ['session'] })

    assert.equal(paths[0]?.searchParams.get('cursor'), 'ts~id')
    assert.equal(paths[0]?.searchParams.get('view'), 'conversations')
    assert.equal(paths[1]?.searchParams.get('mutationsOnly'), 'true')
    assert.equal(paths[2]?.pathname, '/_workspace/agent-journal/session')
    assert.equal(paths[3]?.pathname, '/_workspace/agent-journal/export')
    assert.equal(paths[3]?.searchParams.get('format'), 'zip')
    assert.equal(paths[3]?.searchParams.get('sessionIds'), 'session')
    assert(paths.every((url) => url.searchParams.get('teamId') === 'team'))
    assert(result.saved)
    assert.equal(result.sessionCount, 1)
    assert.equal(result.eventCount, 2)
    assert.equal(result.fileCount, 7)
    assert.match(downloads[0] ?? '', /^ngertiin-compliance-audit-.*\.zip$/)
  } finally {
    clearWorkspaceAuditDownloads()
    globalThis.fetch = formerFetch
    if (formerDocument) Object.defineProperty(globalThis, 'document', formerDocument)
    else Reflect.deleteProperty(globalThis, 'document')
  }
})
