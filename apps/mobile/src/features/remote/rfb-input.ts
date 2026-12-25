export function pointerEvent(x: number, y: number, buttons: number): Uint8Array {
  return Uint8Array.of(5, buttons, x >> 8, x & 255, y >> 8, y & 255)
}

export function keyEvent(sym: number, down: boolean): Uint8Array {
  return Uint8Array.of(
    4,
    down ? 1 : 0,
    0,
    0,
    sym >>> 24,
    (sym >> 16) & 255,
    (sym >> 8) & 255,
    sym & 255,
  )
}

const SPECIAL: Record<string, number> = { '\n': 0xff0d, '\t': 0xff09, '\b': 0xff08, '\x1b': 0xff1b }

/** X11: Latin-1 as it is, anything else as Unicode above 0x01000000. */
export function keysym(char: string): number {
  const code = char.codePointAt(0)!

  return SPECIAL[char] ?? (code <= 0xff ? code : 0x01000000 + code)
}

/** What a person typed to turn `before` into `after`, with a backspace for each lost character. */
export function typed(before: string, after: string): string[] {
  const from = Array.from(before)
  const to = Array.from(after)
  let same = 0

  while (same < from.length && from[same] === to[same]) same++

  return [...from.slice(same).map(() => '\b'), ...to.slice(same)]
}

const CURLY: Record<string, string> = {
  '“': '"',
  '”': '"',
  '‘': "'",
  '’': "'",
  '–': '-',
  '—': '--',
}

/** iOS bends quotes and joins dashes while someone types, which breaks a command or a password. */
export const straight = (text: string): string =>
  text.replace(/[“”‘’–—]/g, (char) => CURLY[char] ?? char)
