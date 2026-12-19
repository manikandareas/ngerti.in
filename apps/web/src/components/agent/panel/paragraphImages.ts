import { t } from '../../../i18n'
import { isAppWebUrl } from '../../../lib/webBaseUrl'

import type { Element } from 'hast'

export type ChatImage = { url: string; fileName: string; source?: string }

// Only group sanitized paragraphs made entirely of web images. Leave inline
// icons, captions and authenticated attachment markers to the normal renderer.
export function paragraphImages(node: Element) {
  const images: ChatImage[] = []

  for (const part of node.children) {
    if (part.type === 'text' && !part.value.trim()) continue
    if (part.type !== 'element') return
    const linked = part.tagName === 'a' && part.children.length === 1
    const img = linked ? part.children[0] : part

    if (img.type !== 'element' || img.tagName !== 'img') return
    const { src, alt, width, height } = img.properties

    if (width || height || typeof src !== 'string' || !/^https?:\/\//i.test(src)) return
    if (isAppWebUrl(src)?.pathname.startsWith('/_reply-images/')) return
    const source = linked ? part.properties.href : src

    if (typeof source !== 'string' || !/^https?:\/\//i.test(source)) return
    images.push({ url: src, fileName: String(alt ?? t('Image')), source })
  }

  return images.length ? images : undefined
}
