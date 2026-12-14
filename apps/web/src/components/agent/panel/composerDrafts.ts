import { accountScoped } from '../../../app/accountStorage.ts'

export type DraftMention =
  { start: number; name: string; userId: string } | { start: number; url: string }
export type ComposerDraft = {
  text: string
  filePaths: string[]
  folderPaths: string[]
  mentions?: DraftMention[]
  selection?: { anchor: number; focus: number }
}

type StoredDraft = ComposerDraft & { updatedAt: number }
type DraftStore = { owner: string | null; drafts: Record<string, StoredDraft> }
type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>

const STORAGE_KEY = 'ngertiin.agent.composerDrafts.v1'
const MAX_RECENT_DRAFTS = 50
const MAX_TEXT_LENGTH = 100_000

const changeEvent = 'ngertiin:composer-drafts'

export function subscribeComposerDrafts(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === accountScoped(STORAGE_KEY)) listener()
  }

  window.addEventListener(changeEvent, listener)
  window.addEventListener('storage', onStorage)

  return () => {
    window.removeEventListener(changeEvent, listener)
    window.removeEventListener('storage', onStorage)
  }
}

// Read once for the whole sidebar. Only new task drafts may show a text preview.
export function sidebarDrafts(teamId: string) {
  const { owner, drafts } = read(defaultStorage())
  const previews = new Map<string, string>()

  if (!owner) return previews
  const prefix = `${teamId}:`
  const collect = (key: string, draft: ComposerDraft) => {
    if (!key.startsWith(prefix) || (!draft.text.trim() && !draft.filePaths.length)) return
    const id = key.slice(prefix.length)

    previews.set(
      id,
      id.startsWith('new:code:') ? draft.text.trim().split('\n', 1)[0].slice(0, 160) : '',
    )
  }

  for (const [key, draft] of Object.entries(drafts)) collect(key, draft)
  const suffix = accountScoped('')

  for (const [key, draft] of unsaved)
    if (key.endsWith(suffix)) collect(key.slice(0, key.length - suffix.length), draft)

  return previews
}

// A draft too long for storage stays here until the app reloads. Cut short,
// it would come back with half a pasted-text block in it.
const unsaved = new Map<string, ComposerDraft>()

function defaultStorage(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function read(storage: Storage | undefined, key = accountScoped(STORAGE_KEY)): DraftStore {
  try {
    const parsed = JSON.parse(storage?.getItem(key) ?? 'null') as Partial<DraftStore> | null
    const drafts: Record<string, StoredDraft> = {}

    for (const [key, value] of Object.entries(parsed?.drafts ?? {})) {
      if (typeof value?.text !== 'string') continue
      drafts[key] = {
        text: value.text,
        filePaths: strings(value.filePaths),
        folderPaths: strings(value.folderPaths),
        ...(value.selection &&
        [value.selection.anchor, value.selection.focus].every(
          (n) => Number.isSafeInteger(n) && n >= 0 && n <= value.text.length,
        )
          ? { selection: { anchor: value.selection.anchor, focus: value.selection.focus } }
          : {}),
        ...(Array.isArray(value.mentions)
          ? {
              mentions: value.mentions
                .slice(0, 100)
                .filter(
                  (row: DraftMention) =>
                    row &&
                    typeof row === 'object' &&
                    Number.isSafeInteger(row.start) &&
                    ('url' in row
                      ? typeof row.url === 'string'
                      : typeof row.name === 'string' && typeof row.userId === 'string'),
                ),
            }
          : {}),
        updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : 0,
      }
    }

    return { owner: typeof parsed?.owner === 'string' ? parsed.owner : null, drafts }
  } catch {
    return { owner: null, drafts: {} }
  }
}

function write(storage: Storage | undefined, store: DraftStore): void {
  try {
    storage?.setItem(accountScoped(STORAGE_KEY), JSON.stringify(store))
  } catch {
    // Quota or blocked storage: a draft is a convenience, never an error.
  }
}

/** One draft per conversation. */
export function composerDraftKey(teamId: string | undefined, sessionId: string): string {
  return `${teamId ?? 'no-team'}:${sessionId}`
}

/**
 * One draft per new-conversation composer: each pane and tab (`surface`) has
 * its own, so a split or a new tab starts empty. The first pane keeps the key
 * all of them shared before, so the draft it saved is still there.
 */
export function newChatDraftKey(teamId: string | undefined, surface: string): string {
  // 'primary' is PRIMARY_PANE_ID, the window's first pane.
  return composerDraftKey(teamId, surface === 'primary' ? 'new' : `new:${surface}`)
}

export function isCodeDraftKey(key: string): boolean {
  return key.includes(':new:code:')
}

/** Only migrate a legacy draft store if the signed-in user owns it. */
export function claimComposerDrafts(userId: string, storage = defaultStorage()): void {
  const store = read(storage)

  if (store.owner === userId) return
  unsaved.clear()
  const legacy = accountScoped(STORAGE_KEY) !== STORAGE_KEY ? read(storage, STORAGE_KEY) : undefined

  if (legacy?.owner === userId && !store.owner) {
    write(storage, legacy)
    if (read(storage).owner === userId) {
      try {
        storage?.removeItem(STORAGE_KEY)
      } catch {
        /* A restricted store cannot be migrated. */
      }
    }

    return
  }
  write(storage, { owner: userId, drafts: {} })
}

export function clearComposerDrafts(storage = defaultStorage()): void {
  unsaved.clear()
  try {
    storage?.removeItem(accountScoped(STORAGE_KEY))
  } catch {
    // Blocked storage has nothing to clear.
  }
}

export function loadComposerDraft(key: string, storage = defaultStorage()): ComposerDraft | null {
  const store = read(storage)

  if (!store.owner) return null
  const draft = unsaved.get(accountScoped(key)) ?? store.drafts[key]

  return draft
    ? {
        text: draft.text,
        filePaths: draft.filePaths,
        folderPaths: draft.folderPaths,
        ...(draft.selection ? { selection: draft.selection } : {}),
        ...(draft.mentions?.length ? { mentions: draft.mentions } : {}),
      }
    : null
}

/** An empty draft removes the entry, so a sent message never comes back. */
export function saveComposerDraft(
  key: string,
  draft: ComposerDraft,
  storage = defaultStorage(),
  now = Date.now(),
): void {
  const store = read(storage)

  if (!store.owner) return
  const drafts = new Map(Object.entries(store.drafts))
  const empty = !draft.text.trim() && draft.filePaths.length === 0
  const tooLong = draft.text.length > MAX_TEXT_LENGTH

  const wasUnsaved = unsaved.delete(accountScoped(key))

  if (tooLong && !empty) unsaved.set(accountScoped(key), draft)
  if (empty || tooLong) {
    if (!drafts.delete(key) && !wasUnsaved && !tooLong) return
  } else {
    drafts.set(key, { ...draft, updatedAt: now })
  }
  // Code drafts and their stashes have explicit send/discard lifetimes in the sidebar.
  const overflow = [...drafts]
    .filter(([id]) => !isCodeDraftKey(id))
    .sort(([, a], [, b]) => b.updatedAt - a.updatedAt)
    .slice(MAX_RECENT_DRAFTS)

  for (const [id] of overflow) drafts.delete(id)
  write(storage, { owner: store.owner, drafts: Object.fromEntries(drafts) })
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(changeEvent))
}
