import { getLocales } from 'expo-localization'

const separator = getLocales()[0]?.decimalSeparator ?? '.'

/** 480 KB, 1,2 MB */
export function bytes(size: number): string {
  if (size < 1000 * 1000) return `${String(Math.max(1, Math.round(size / 1000)))} KB`

  return `${(size / 1000 / 1000).toFixed(1).replace('.', separator)} MB`
}
