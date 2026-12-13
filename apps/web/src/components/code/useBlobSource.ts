import { useCallback } from 'react'

type Media = HTMLImageElement | HTMLMediaElement | HTMLIFrameElement

export function useBlobSource(source?: Blob) {
  return useCallback(
    (node: Media | null) => {
      if (!node || !source) return
      const url = URL.createObjectURL(source)

      node.src = url

      return () => URL.revokeObjectURL(url)
    },
    [source],
  )
}
