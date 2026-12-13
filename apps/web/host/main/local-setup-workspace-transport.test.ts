import assert from 'node:assert/strict'
import test from 'node:test'

import { createLocalSetupWorkspaceTransport } from './local-setup-workspace-transport.ts'

test('headless setup uses the same personal instruction and skill store APIs', async () => {
  const team = '0123456789abcdef01234567'
  const base = `/_workspace/teams/${team}`
  const instruction = { id: 'instruction', title: 'Setup', content: 'Fixture', scope: 'personal' as const }
  const calls: string[] = []
  const transport = createLocalSetupWorkspaceTransport(async (path, init) => {
    assert.equal(new Headers(init.headers).get('x-ngertiin-client'), 'workspace')
    calls.push(`${init.method} ${path}`)
    if (init.body instanceof FormData) {
      assert.equal(init.body.get('key'), 'skills/example/SKILL.md')
      const file = init.body.get('file')

      assert.ok(file instanceof Blob)
      assert.equal(await file.text(), '# Fixture')
    }
    if (init.method === 'POST' && path.endsWith('/instructions'))
      assert.deepEqual(JSON.parse(String(init.body)), { title: 'Setup', content: 'Fixture', scope: 'personal' })
    if (init.method === 'DELETE') return new Response(null, { status: 204 })
    if (path.includes('/skills/objects')) return Response.json({ objects: [] })
    if (init.method === 'GET') return Response.json({ personal: [instruction] })

    return Response.json(instruction)
  })

  assert.deepEqual((await transport.listInstructions(team)).personal, [instruction])
  await transport.createInstruction(team, { title: 'Setup', content: 'Fixture', scope: 'personal' })
  await transport.updateInstruction(team, instruction.id, { content: 'Updated' })
  await transport.deleteInstruction(team, instruction.id)
  await transport.teamSkillsListObjects(team, 'personal')
  await transport.teamSkillsPutObject(team, 'skills/example/SKILL.md', {
    filename: 'SKILL.md', bytes: new TextEncoder().encode('# Fixture'),
  }, 'personal')
  await transport.teamSkillsDeleteObject(team, 'skills/example/SKILL.md', 'personal')
  await transport.teamSkillsDeleteSkill(team, 'example', 'personal')
  assert.deepEqual(calls, [
    `GET ${base}/instructions`,
    `POST ${base}/instructions`,
    `PATCH ${base}/instructions/instruction`,
    `DELETE ${base}/instructions/instruction`,
    `GET ${base}/skills/objects?scope=personal`,
    `POST ${base}/skills/object?scope=personal`,
    `DELETE ${base}/skills/object?key=skills%2Fexample%2FSKILL.md&scope=personal`,
    `DELETE ${base}/skills/skill?name=example&scope=personal`,
  ])
})
