// The composer only needs a small thumbnail. The selected File itself stays
// unchanged for the subsequent upload, including when a preview is unavailable.
const THUMBNAIL_EDGE = 256
const MAX_PREVIEW_INPUT_BYTES = 16 * 1024 * 1024
const MAX_FALLBACK_BYTES = 256 * 1024

export async function workspaceImagePreview(file: File): Promise<string | null> {
  if (!file.type.startsWith('image/') || file.size > MAX_PREVIEW_INPUT_BYTES) return null

  if (typeof createImageBitmap === 'function' && typeof document !== 'undefined') {
    let bitmap: ImageBitmap | undefined
    let canvas: HTMLCanvasElement | undefined

    try {
      bitmap = await createImageBitmap(file, {
        resizeWidth: THUMBNAIL_EDGE,
        resizeHeight: THUMBNAIL_EDGE,
        resizeQuality: 'medium',
      })
      canvas = document.createElement('canvas')
      canvas.width = THUMBNAIL_EDGE
      canvas.height = THUMBNAIL_EDGE
      const context = canvas.getContext('2d')

      if (context) {
        context.drawImage(bitmap, 0, 0, THUMBNAIL_EDGE, THUMBNAIL_EDGE)

        return canvas.toDataURL('image/webp', 0.8)
      }
    } catch {
      // Unsupported formats can still use the small-file fallback below.
    } finally {
      bitmap?.close()
      if (canvas) {
        canvas.width = 0
        canvas.height = 0
      }
    }
  }

  if (file.size > MAX_FALLBACK_BYTES || typeof FileReader === 'undefined') return null

  return new Promise((resolve) => {
    const reader = new FileReader()

    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
    reader.onerror = () => resolve(null)
    reader.onabort = () => resolve(null)
    reader.readAsDataURL(file)
  })
}
