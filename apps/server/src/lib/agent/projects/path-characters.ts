/** Control characters are never valid in project paths or references. */
export function hasAsciiControl(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)

    if (code < 32 || code === 127) return true
  }

  return false
}
