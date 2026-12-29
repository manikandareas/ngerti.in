import { ink } from './options'

// The real components detect the locale at import time and save sidebar preferences.
// Keep both in this document so a comparison never changes a user's regular workspace.
const values = new Map([
  ['ngertiin.locale', 'id'],
  ['atlas.theme', ink ? 'dark' : 'light'],
])
const storage: Storage = {
  get length() {
    return values.size
  },
  key: (index: number) => Array.from(values.keys())[index] ?? null,
  clear: () => values.clear(),
  removeItem: (name: string) => values.delete(name),
  getItem: (name: string) => values.get(name) ?? null,
  setItem: (name: string, value: string) => values.set(name, value),
}

Object.defineProperty(window, 'localStorage', { value: storage, configurable: true })
