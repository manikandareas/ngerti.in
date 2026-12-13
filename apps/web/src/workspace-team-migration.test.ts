import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'

import { clearWorkspaceTeamMigration, workspaceTeamMigration } from './workspace-team-migration.ts'

const originalFetch = globalThis.fetch
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')

afterEach(() => {
  clearWorkspaceTeamMigration()
  globalThis.fetch = originalFetch
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument)
  else Reflect.deleteProperty(globalThis, 'document')
})

test('ZIP import reposts the selected File bound to its preview digest and account', async () => {
  const archive = new File(['zip'], 'team.zip')
  const sha256 = 'a'.repeat(64)
  let changes = 0
  const input = Object.assign(new EventTarget(), {
    files: [archive],
    click() {
      this.dispatchEvent(new Event('change'))
    },
  })

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => input },
  })
  globalThis.fetch = (async (url, options) => {
    if (url === '/_workspace/auth/me') return Response.json({ id: 'account' })
    const headers = new Headers(options?.headers)

    assert.equal(headers.get('Content-Type'), 'application/zip')
    assert.equal(headers.get('X-Migration-Account'), 'account')
    assert.equal(options?.body, archive)
    if (url === '/_workspace/teams/migration/preview')
      return Response.json({ name: 'Archive team', sha256 })
    assert.equal(url, '/_workspace/teams/migration/import')
    assert.equal(headers.get('X-Migration-SHA256'), sha256)
    assert.equal(headers.get('X-Migration-Source-Member'), 'former-member')
    changes++

    return Response.json({ team: { id: 'new-team' } }, { status: 201 })
  }) as typeof fetch

  const preview = await workspaceTeamMigration.atlasPreviewTeamImport()

  assert(preview)
  assert.equal(preview.name, 'Archive team')
  const result = await workspaceTeamMigration.atlasConfirmTeamImport(preview.token, 'former-member')

  assert.equal(result.id, 'new-team')
  await assert.rejects(
    workspaceTeamMigration.atlasConfirmTeamImport(preview.token),
    /Choose the team ZIP again/,
  )
  const another = await workspaceTeamMigration.atlasPreviewTeamImport()

  assert(another)
  clearWorkspaceTeamMigration()
  await assert.rejects(
    workspaceTeamMigration.atlasConfirmTeamImport(another.token),
    /Choose the team ZIP again/,
  )
  assert.equal(changes, 1)
})

test('ZIP export hands a bounded download to the renderer and rejects oversized responses', async () => {
  let size = 3
  const downloads: string[] = []
  const link = {
    href: '',
    download: '',
    click() {
      downloads.push(this.download)
    },
    remove() {},
  }

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: () => link,
      body: { append() {} },
    },
  })
  globalThis.fetch = (async (url, options) => {
    if (url === '/_workspace/auth/me') return Response.json({ id: 'account' })
    assert.equal(url, '/_workspace/teams/0123456789abcdef01234567/migration/export')
    assert.equal(new Headers(options?.headers).get('X-Migration-Account'), 'account')

    return new Response('zip', {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Length': String(size),
      },
    })
  }) as typeof fetch
  assert.equal(await workspaceTeamMigration.atlasExportTeam('0123456789abcdef01234567'), true)
  assert.deepEqual(downloads, ['ngertiin-team.zip'])
  assert.match(link.href, /^blob:/)
  size = 101 * 1024 * 1024
  await assert.rejects(
    workspaceTeamMigration.atlasExportTeam('0123456789abcdef01234567'),
    /exceeds 100 MiB/,
  )
  assert.deepEqual(downloads, ['ngertiin-team.zip'])
})
