// What the key row and the keyboard send to the shell.
const NAMED: Record<string, string> = {
  esc: '\x1b',
  tab: '\t',
  up: '\x1b[A',
  enter: '\r',
  backspace: '\x7f',
}

/** The server takes at most this much UTF-8 in one `input` frame. */
const MAX_INPUT_BYTES = 16 * 1024

export function encodeKey(key: string, ctrl: boolean): string {
  const named = NAMED[key]

  if (named) return named
  if (!ctrl || key.length !== 1) return key
  if (key === '/') return '\x1f'

  return /[a-z@[\\\]^_]/i.test(key)
    ? String.fromCharCode(key.toUpperCase().charCodeAt(0) & 31)
    : key
}

const utf8Bytes = (code: number): number => {
  if (code < 0x80) return 1
  if (code < 0x800) return 2

  return code < 0x10000 ? 3 : 4
}

/** Cuts a paste into frames without cutting a character. */
export function splitInput(text: string, max = MAX_INPUT_BYTES): string[] {
  const parts: string[] = []
  let part = ''
  let bytes = 0

  for (const char of text) {
    const size = utf8Bytes(char.codePointAt(0)!)

    if (bytes + size > max) {
      parts.push(part)
      part = ''
      bytes = 0
    }
    part += char
    bytes += size
  }

  return part ? [...parts, part] : parts
}
