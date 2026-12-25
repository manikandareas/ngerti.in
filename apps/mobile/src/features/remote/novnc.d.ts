// What the decoder uses of noVNC 1.7.0, whose community types describe an older entry. The names
// with an underscore are its own: check them when its version changes.
declare module '@novnc/novnc' {
  export const h264Checked: Promise<void>

  export default class RFB extends EventTarget {
    static readonly messages: { clientEncodings: (sock: object, encodings: number[]) => void }
    constructor(box: HTMLElement, channel: object, options?: { shared?: boolean })
    viewOnly: boolean
    scaleViewport: boolean
    background: string
    disconnect(): void
    _FBU: { x: number; y: number; encoding: number }
    _resize(width: number, height: number): void
    _handleRect(): boolean
    _updateCursor(
      pixels: Uint8Array,
      hotX: number,
      hotY: number,
      width: number,
      height: number,
    ): void
  }
}
