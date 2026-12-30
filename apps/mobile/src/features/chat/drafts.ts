import type { Outgoing } from './types'
export type Draft = { text: string; files: Outgoing['files']; work?: { id: string; title: string } }

export const EMPTY: Draft = { text: '', files: [] }
// What was being written stays with its chat while the app runs.
const unsent = new Map<string, Draft>()

export const draftOf = (key: string) => unsent.get(key)
export function saveDraft(key: string, draft: Draft) {
  if (draft.text || draft.files.length) unsent.set(key, draft)
  else unsent.delete(key)
}
export const draftWork = (chatId: string) => unsent.get(chatId)?.work
export const hasDrafts = (server: string) =>
  [...unsent.keys()].some((key) => key.startsWith(`${server}/`))

export function forgetDrafts(server: string) {
  for (const key of unsent.keys()) if (key.startsWith(`${server}/`)) unsent.delete(key)
}
