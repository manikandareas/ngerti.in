import assert from 'node:assert/strict'
import test from 'node:test'

import { QueryClient, QueryObserver } from '@tanstack/react-query'

import {
  historyWindowTooLarge,
  installThreadCacheBudget,
  WARM_THREAD_BYTES,
  WARM_THREAD_LIMIT,
  WARM_WORKSPACE_LIMIT,
} from './threadCache.ts'

const key = (id: string) => ['team', 'fixture', 'channel', id]
const settle = async () => {
  await Promise.resolve()
  await Promise.resolve()
}

test('warm thread cache is bounded without evicting active queries or unrelated data', async () => {
  const client = new QueryClient()

  installThreadCacheBudget(client)
  client.setQueryData(key('active'), { messages: ['active'] })
  const observer = new QueryObserver(client, { queryKey: key('active'), enabled: false })
  const release = observer.subscribe(() => {})

  client.setQueryData(['other'], { keep: true })
  for (let index = 0; index < 20; index++)
    client.setQueryData(key(String(index)), { messages: [String(index)] })
  await settle()
  assert.equal(client.getQueryCache().findAll({ queryKey: ['team'] }).length, WARM_THREAD_LIMIT + 1)
  assert.ok(client.getQueryData(key('active')))
  assert.ok(client.getQueryData(['other']))
  client.setQueryData(key('oversized'), { messages: ['x'.repeat(WARM_THREAD_BYTES)] })
  await settle()
  assert.equal(client.getQueryData(key('oversized')), undefined)
  release()
  client.clear()
})

test('Task and Bot windows share the inactive budget; active history has a row and byte ceiling', async () => {
  const client = new QueryClient()

  installThreadCacheBudget(client)
  for (let i = 0; i < 8; i++) {
    client.setQueryData(key(String(i)), { messages: [String(i)] })
    client.setQueryData(['team', 'fixture', 'task-window', String(i)], { messages: [String(i)] })
  }
  await settle()
  assert.equal(client.getQueryCache().getAll().length, WARM_THREAD_LIMIT)
  assert.equal(historyWindowTooLarge(Array(1000).fill('message')), false)
  assert.equal(historyWindowTooLarge(Array(1001).fill('message')), true)
  assert.equal(historyWindowTooLarge([{ text: 'x'.repeat(4 * 1024 * 1024) }]), true)
  client.clear()
})

test('inactive project-workspace file and patch queries have their own bounded LRU budget', async () => {
  const client = new QueryClient()

  installThreadCacheBudget(client)
  for (let i = 0; i < WARM_WORKSPACE_LIMIT + 10; i++)
    client.setQueryData(['project-workspace', 't', 's', 'b', 'file', `f${String(i)}.ts`, 'preview'], {
      text: `file-${String(i)}`,
    })
  client.setQueryData(['project-workspace', 't', 's', 'b', 'git', '.'], { available: true })
  await settle()
  const files = client
    .getQueryCache()
    .getAll()
    .filter((q) => q.queryKey.includes('file'))

  assert.equal(files.length, WARM_WORKSPACE_LIMIT)
  assert.ok(client.getQueryData(['project-workspace', 't', 's', 'b', 'git', '.']))
  client.clear()
})
