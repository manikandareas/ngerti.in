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
