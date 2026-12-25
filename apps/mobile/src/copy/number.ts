import { getLocales } from 'expo-localization'

const [locale] = getLocales()
const separator = locale?.decimalSeparator ?? '.'
const units = locale?.languageCode === 'id' ? [' rb', ' jt', ' M'] : ['K', 'M', 'B']

/** 950, 12 rb, 3,4 jt. Hermes on iOS has no compact notation of its own. */
export function compact(value: number): string {
  let size = Math.round(value)
  let unit = -1

  while (size >= 1000 && unit < units.length - 1) {
    size /= 1000
    unit++
  }
  if (unit === -1) return String(size)

  return `${size < 10 ? size.toFixed(1).replace('.', separator) : String(Math.round(size))}${units[unit]}`
}
