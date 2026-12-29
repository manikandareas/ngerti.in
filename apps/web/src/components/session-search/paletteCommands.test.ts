import assert from 'node:assert/strict'
import test from 'node:test'

import { matchPaletteCommands, PALETTE_COMMANDS } from './paletteCommands.ts'

test('a page name finds its sidebar page', () => {
  assert.deepEqual(
    matchPaletteCommands('skills').map(({ id, group }) => ({ id, group })),
    [{ id: 'team.agent-skills', group: 'Go to' }],
  )
})

test('the shortcut names the actual destination in each mode', () => {
  const action = (q: string, code = false) => matchPaletteCommands(q, [], [], false, code).find((item) => item.id === 'new-chat')

  assert.equal(action('New task'), undefined)
  assert.equal(action('Message a Bot')?.combo, 'mod+n')
  assert.equal(action('New task', true)?.combo, 'mod+n')
  assert.equal(action('Message a Bot', true), undefined)
})

test('every action carries its shortcut from the cheat sheet', () => {
  for (const command of PALETTE_COMMANDS.filter(({ group }) => group === 'Actions')) {
    assert.ok(command.combo, command.id)
  }
})

test('a label that starts with the query ranks ahead of one that only contains it', () => {
  const ids = matchPaletteCommands('t').map(({ id }) => id)

  // "Toggle sidebar" (a word starts with t) is declared after Connectors (t inside a word).
  assert.ok(ids.indexOf('toggle-sidebar') < ids.indexOf('team.integrations'), ids.join(', '))
})

test('an empty query lists no commands', () => {
  assert.deepEqual(matchPaletteCommands('  '), [])
})

test('another team is found by name and switches to it', () => {
  const teams = [
    { id: 't1', name: 'Zeabur Inc.' },
    { id: 't2', name: 'Design Team' },
  ]

  const found = matchPaletteCommands('design', teams).map(({ id, label }) => ({ id, label }))

  assert.ok(!found.some(({ id }) => id === 'team.designs'))
  assert.deepEqual(
    found.filter(({ id }) => id.startsWith('switch-team:')),
    [{ id: 'switch-team:t2', label: 'Switch to Design Team' }],
  )
  assert.ok(matchPaletteCommands('switch', teams).length >= 2)
})

test('only the focused checkout offers navigation and a fallback for a symbol', () => {
  const code = ['launcher', 'files', 'search', 'terminal'].map((name) => ({
    ...PALETTE_COMMANDS[0],
    id: 'code.' + name,
    label: name,
  }))
  const symbol = 'splitProjectRows'

  assert.deepEqual(
    matchPaletteCommands(' ', [], code).map((item) => item.id),
    ['code.launcher', 'code.files', 'code.search'],
  )
  assert.deepEqual(matchPaletteCommands(symbol, [], [], true), [])
  assert.deepEqual(matchPaletteCommands(symbol, [], code.slice(0, 2), true), [])
  assert.deepEqual(matchPaletteCommands(symbol, [], code), [])
  const [search] = matchPaletteCommands(symbol, [], code, true)

  assert.equal(search.id, 'code.searchText')
  assert.match(search.label, /splitProjectRows/)
  assert.equal(search.combo, undefined)
  assert.equal(matchPaletteCommands('terminal', [], code, true)[0].id, 'code.terminal')
})
