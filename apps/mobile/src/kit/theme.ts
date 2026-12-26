import Storage from 'expo-sqlite/kv-store'
import { Uniwind } from 'uniwind'

const key = 'appearance.theme'
export const themes = ['system', 'light', 'dark'] as const
type Theme = (typeof themes)[number]

export function restoreTheme() {
  try {
    const saved = Storage.getItemSync(key)
    if (saved === 'light' || saved === 'dark') Uniwind.setTheme(saved)
  } catch {
    // Keep the device theme if preferences cannot be read at startup.
  }
}

export function setTheme(value: Theme) {
  Storage.setItemSync(key, value)
  Uniwind.setTheme(value)
}
