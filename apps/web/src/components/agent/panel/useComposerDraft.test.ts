import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type { ComposerState } from './useComposerState'

// Effects run as the hook mounts, and refs are plain objects: one mount is all this covers.
mock.module('react', {
  namedExports: {
    useEffect: (effect: () => void) => {
      effect()
    },
    useLayoutEffect: (effect: () => void) => {
      effect()
    },
    useRef: <T>(current: T) => ({ current }),
  },
})
const taskLink = 'https://app.example.test/teams/team/agent/task'

mock.module('./composerSerialize.ts', {
  namedExports: {
    serializeNode: () => '',
    focusAtEnd: () => {},
    restoreEditorText: () => {},
    draftMentions: () => [{ start: 5, url: taskLink }],
  },
})
mock.module('./attachments.ts', { namedExports: { isImageAttachmentPath: () => false } })

const items = new Map<string, string>()

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
    removeItem: (key: string) => items.delete(key),
  },
})
Object.defineProperty(globalThis, 'window', { configurable: true, value: new EventTarget() })
Object.assign(globalThis.window, { setTimeout, clearTimeout })

const { claimComposerDrafts, loadComposerDraft } = await import('./composerDrafts.ts')
const { useComposerDraft } = await import('./useComposerDraft.ts')

test('a reload right after an edit keeps that edit, not the draft saved before it', () => {
  let text = ''
  const editListenerRef: { current: (() => void) | null } = { current: null }
  const state = {
    composingRef: { current: false },
    editListenerRef,
    filePaths: [],
    folderPaths: new Set<string>(),
    readText: () => text,
    ref: { current: {} },
    setFilePaths: () => {},
    setFolderPaths: () => {},
    syncEmpty: () => {},
  } as unknown as ComposerState

  claimComposerDrafts('user')
  useComposerDraft(state, 'team:session')
  text = 'Read ' + taskLink
  editListenerRef.current!()
  window.dispatchEvent(new Event('pagehide'))
  assert.equal(loadComposerDraft('team:session')?.text, text)
  assert.deepEqual(loadComposerDraft('team:session')?.mentions, [{ start: 5, url: taskLink }])

  // Cleared, then the page goes away before the save delay is up.
  text = ''
  editListenerRef.current!()
  window.dispatchEvent(new Event('pagehide'))
  assert.equal(loadComposerDraft('team:session'), null)
})

test('a selection-only checkpoint retains direction, committed text and files', async () => {
  const doc = new EventTarget()
  const text = 'Ready 🙂日本'
  const composingRef = { current: false }
  const editListenerRef = { current: null as null | (() => void) }
  const el = { ownerDocument: doc, contains: (n: unknown) => n === node }
  const node = { nodeType: 3, nodeName: '#text', parentNode: el }

  Object.defineProperty(globalThis, 'Node', { configurable: true, value: { TEXT_NODE: 3 } })
  Object.assign(doc, {
    activeElement: el,
    getSelection: () => ({
      anchorNode: node,
      focusNode: node,
      anchorOffset: text.length,
      focusOffset: text.length - 2,
      isCollapsed: false,
    }),
  })
  const state = {
    composingRef,
    editListenerRef,
    filePaths: ['file.txt'],
    folderPaths: new Set<string>(),
    readText: () => text + (composingRef.current ? 'preedit' : ''),
    ref: { current: el },
  } as unknown as ComposerState

  useComposerDraft(state, 'team:cursor')
  window.dispatchEvent(new Event('pagehide'))
  doc.dispatchEvent(new Event('selectionchange'))
  composingRef.current = true
  assert.ok(editListenerRef.current)
  editListenerRef.current()
  await new Promise((resolve) => setTimeout(resolve, 300))
  const draft = loadComposerDraft('team:cursor')

  assert.deepEqual(draft?.selection, { anchor: text.length, focus: text.length - 2 })
  assert.deepEqual(draft?.filePaths, ['file.txt'])
  window.dispatchEvent(new Event('pagehide'))
  assert.equal(loadComposerDraft('team:cursor')?.text, text)
})
