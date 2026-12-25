/** Hex colours as RGBA bytes; an empty cell stays clear. */
export function rgba(pixels: (string | null)[]): Uint8Array {
  const bytes = new Uint8Array(pixels.length * 4)

  pixels.forEach((color, i) => {
    if (!color) return
    const hex = color.length === 4 ? color.slice(1).replace(/./g, '$&$&') : color.slice(1)
    const value = Number.parseInt(hex, 16)

    bytes.set([value >> 16, (value >> 8) & 255, value & 255, 255], i * 4)
  })

  return bytes
}
