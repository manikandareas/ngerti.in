import assert from 'node:assert/strict'
import test from 'node:test'

import {
  clearWorkspaceLocalSkills,
  reviewWorkspaceSkills,
  workspaceLocalSkills,
} from './workspace-local-skills.ts'

function file(path: string, body: string) {
  const value = new File([body], path.split('/').pop()!, { lastModified: 1_000 })

  Object.defineProperty(value, 'webkitRelativePath', { value: path })

  return value
}

test('selected skill folders are reviewed and uploaded sequentially without replacing existing skills', async () => {
  const originalFetch = globalThis.fetch
  const teamId = '0123456789abcdef01234567'
  const prefix = `/_workspace/teams/${teamId}/skills`
  const uploaded: string[][] = []

  globalThis.fetch = (async (url, init) => {
    if (url === `${prefix}/objects?scope=personal`) return Response.json({ objects: [{ key: 'skills/existing/SKILL.md' }] })
    assert.equal(url, `${prefix}/object?scope=personal`)
    assert.equal(init?.method, 'POST')
    assert.ok(init?.body instanceof FormData)
    const key = init.body.get('key')
    const selectedFile = init.body.get('file')

    assert.ok(typeof key === 'string')
    assert.ok(selectedFile instanceof Blob)
    uploaded.push([key, await selectedFile.text()])

    return Response.json({ key })
  }) as typeof fetch
  try {
    const marker = '---\ndescription: Example writing skill\n---\n# Example'
    const reviewed = await reviewWorkspaceSkills([
      file('skills/example/SKILL.md', marker),
      file('skills/example/examples/notes.txt', 'Example notes'),
      file('skills/existing/SKILL.md', '# Existing'),
      file('skills/unreviewed/notes.txt', 'No skill marker'),
      file('skills/example/node_modules/large.js', 'Skipped'),
    ])

    assert.deepEqual(reviewed.map(({ name, fileCount }) => [name, fileCount]), [['example', 2], ['existing', 1]])
    assert.equal(reviewed[0]?.description, 'Example writing skill')
    const results = await workspaceLocalSkills.teamSkillsImportLocal(teamId, 'personal', reviewed.map((skill) => ({ id: skill.id, reviewed: skill.files })))

    assert.deepEqual(results.map(({ name, status, reason }) => [name, status, reason]), [['example', 'imported', undefined], ['existing', 'skipped', 'name_taken']])
    assert.deepEqual(uploaded, [['skills/example/SKILL.md', marker], ['skills/example/examples/notes.txt', 'Example notes']])
    const expired = await workspaceLocalSkills.teamSkillsImportLocal(teamId, 'personal', [{ id: reviewed[0]!.id, reviewed: reviewed[0]!.files }])

    assert.equal(expired[0]?.reason, 'missing')
  } finally {
    clearWorkspaceLocalSkills()
    globalThis.fetch = originalFetch
  }
})
