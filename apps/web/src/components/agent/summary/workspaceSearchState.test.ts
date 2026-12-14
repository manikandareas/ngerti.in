import assert from 'node:assert/strict'
import test from 'node:test'

import {
  forgetWorkspaceSearch,
  rememberWorkspaceSearch,
  workspaceSearchState,
} from './workspaceSearchState.ts'

test('a warm switch restores the submitted search and an unsent edit only in its own checkout', () => {
  const state = { query: 'rows', draft: 'rows edit', scroll: 120 }

  rememberWorkspaceSearch('me:task:checkout:search', state)
  assert.deepEqual(workspaceSearchState('me:task:checkout:search'), state)
  for (const key of [
    'me:task:checkout:files',
    'me:task:other:search',
    'other:task:checkout:search',
  ])
    assert.equal(workspaceSearchState(key).draft, '')
  assert.deepEqual(workspaceSearchState('me:task:checkout:search', 'new'), {
    query: 'new',
    draft: 'new',
    scroll: 0,
  })
  const closed = forgetWorkspaceSearch('me:task:checkout:search')

  assert.deepEqual(closed, state)
  assert.equal(workspaceSearchState('me:task:checkout:search').query, '')
  assert.equal(forgetWorkspaceSearch('me:task:checkout:search'), undefined)
  rememberWorkspaceSearch('me:task:checkout:search', closed)
  assert.deepEqual(workspaceSearchState('me:task:checkout:search'), state)
})

test('search history stays bounded in a long-lived window', () => {
  for (let i = 0; i < 80; i++)
    rememberWorkspaceSearch(String(i), { query: 'rows', draft: 'rows', scroll: 0 })
  assert.equal(workspaceSearchState('0').query, '')
  assert.equal(workspaceSearchState('79').query, 'rows')
})
