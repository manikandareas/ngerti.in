import assert from 'node:assert/strict'

import { test } from 'bun:test'

import {
  claimComposerDrafts,
  composerDraftKey,
  loadComposerDraft,
  newChatDraftKey,
  saveComposerDraft,
} from '../../../components/agent/panel/composerDrafts'
import { setStorageAccount, writeAccountStorage } from '../../accountStorage'

import { finishOpening, newCodeDraft, openingCodeTask, workMode } from './workMode'

const store = new Map<string, string>()
const draftKey = (id: string) => newChatDraftKey('team', `code:${id}`)

Object.assign(globalThis, {
  window: globalThis,
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  },
})
setStorageAccount('owner@example.test')

function restore(pane: string, draftId: string) {
  writeAccountStorage(
    `ngertiin.workMode.v1.${JSON.stringify(['team', pane])}`,
    JSON.stringify({
      mode: 'code',
      flow: 'bot',
      code: null,
      draftId,
      draftNumber: 12,
      drafts: [
        null,
        { id: 'broken', selection: { mode: 'unknown' } },
        { id: 'bad-base', selection: { mode: 'worktree', baseRefs: { main: 0 } } },
        { id: 'bad-existing', selection: { mode: 'existing' } },
        { id: 'bad-choices', choices: { bot: null }, selection: { mode: 'root' } },
        { id: 'first', number: 8, selection: { mode: 'root' } },
        { id: 'first', number: 9, selection: { mode: 'worktree' } },
        { id: 'second', selection: { mode: 'existing', path: '/work' } },
      ],
    }),
  )

  return workMode('team', pane)
}

test('restore keeps the selected valid draft and both modes despite invalid siblings', () => {
  const state = restore('left', 'second')

  assert.equal(state.mode, 'code')
  assert.equal(state.flow, 'bot')
  assert.equal(state.draftId, 'second')
  assert.deepEqual(
    state.drafts.map((draft) => [draft.id, draft.number]),
    [
      ['first', 8],
      ['second', 1],
    ],
  )
  newCodeDraft('team', 'left')
  assert.equal(workMode('team', 'left').drafts[0].number, 13)
})

test('a rejected draft selection falls back to a surviving draft in the same pane', () => {
  assert.equal(restore('right', 'broken').draftId, 'first')
})

test('an empty recovered draft list preserves the last Flow and Code conversations', () => {
  writeAccountStorage(
    `ngertiin.workMode.v1.${JSON.stringify(['team', 'saved'])}`,
    JSON.stringify({
      mode: 'flow',
      flow: 'bot',
      code: 'task',
      draftNumber: -2,
      draftId: 'broken',
      drafts: [{ id: 'broken', selection: null }],
    }),
  )
  const state = workMode('team', 'saved')

  assert.equal(state.mode, 'flow')
  assert.equal(state.flow, 'bot')
  assert.equal(state.code, 'task')
  assert.equal(state.draftId, undefined)
  assert.deepEqual(state.drafts, [])
  newCodeDraft('team', 'saved')
  assert.equal(workMode('team', 'saved').drafts[0].number, 1)
})

test('Code drafts survive ordinary chat eviction until admitted or discarded', () => {
  claimComposerDrafts('owner')
  newCodeDraft('team', 'primary', 'project', 'First prompt')
  const first = workMode('team', 'primary').drafts[0]
  const stashKey = `stash:${draftKey(first.id)}`
  const stash = { text: 'Later', filePaths: ['note.txt'], folderPaths: [] }

  saveComposerDraft(stashKey, stash)
  for (let i = 1; i <= 50; i++) {
    newCodeDraft('team', 'primary', 'project', 'Another prompt')
    saveComposerDraft(composerDraftKey('team', `session-${String(i)}`), stash)
  }
  const { drafts } = workMode('team', 'primary')

  assert.equal(drafts.length, 51)
  for (const draft of drafts) assert.ok(loadComposerDraft(draftKey(draft.id))?.text)
  assert.equal(loadComposerDraft(draftKey(first.id))?.text, 'First prompt')
  assert.deepEqual(loadComposerDraft(stashKey), stash)
  assert.deepEqual(loadComposerDraft(composerDraftKey('team', 'session-1')), stash)

  openingCodeTask('team', 'primary', 'sent', first)
  finishOpening('team', 'primary', 'sent', true)
  assert.equal(loadComposerDraft(draftKey(first.id)), null)
  assert.equal(loadComposerDraft(stashKey), null)
  assert.deepEqual(loadComposerDraft(`stash:${composerDraftKey('team', 'sent')}`), stash)
})
