import clsx from 'clsx'
import { Copy, Download, Expand, ExternalLink } from 'lucide-react'
import { useRef, useState } from 'react'

import { readBoundedResponse } from '../../../../host/fileTransfer/read'
import { t } from '../../../i18n'
import { toast } from '../../ui/toast'

import { usePreviewUrl } from './chatMedia'
import { ImageLightbox } from './messageInline'

import type { ChatImage } from './paragraphImages'

export const IMAGE_FRAME = 'block w-[30rem] max-w-full aspect-[4/3] rounded-xl bg-surface-sunken'
const action =
  'grid size-7 shrink-0 place-items-center rounded-md text-white hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white'

// Fetch bytes only for an explicit copy or download.
async function imageBlob(url: string) {
  const response = await fetch(url, {
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(15000),
  })
  const type = response.headers.get('content-type')?.split(';')[0]

  if (!type || !/^image\/(png|jpeg|webp|gif|avif)$/i.test(type))
    throw new Error('Unsupported image')
  const bytes = await readBoundedResponse(response, 16 * 1024 * 1024)

  if (!bytes) throw new Error('Image unavailable or too large')

  return new Blob([bytes], { type })
}

async function png(url: string) {
  const blob = await imageBlob(url)

  if (blob.type === 'image/png') return blob
  const bitmap = await createImageBitmap(blob)

  try {
    if (bitmap.width * bitmap.height > 16_000_000) throw new Error('Image too large')
    const canvas = document.createElement('canvas')

    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext('2d')

    if (!context) throw new Error('Canvas unavailable')
    context.drawImage(bitmap, 0, 0)

    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (value) => (value ? resolve(value) : reject(new Error('Image conversion failed'))),
        'image/png',
      ),
    )
  } finally {
    bitmap.close()
  }
}

function ImageTile({
  image,
  onOpen,
  onDownload,
  onError,
  compact,
  more = 0,
}: {
  image: ChatImage
  onOpen: () => void
  onDownload?: () => void
  onError?: () => void
  compact?: boolean
  more?: number
}) {
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const { url, fileName, source } = image
  const tile = useRef<HTMLSpanElement>(null)
  const src = usePreviewUrl(url, { target: tile })
  const copy = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png(src ?? url) })])
      toast.success(t('Copied'))
    } catch {
      toast.error(t('Could not copy image'))
    }
  }

  return (
    <span
      ref={tile}
      className={clsx(
        'group/photo relative isolate overflow-hidden ring-1 ring-inset ring-line-control',
        compact ? 'block aspect-square min-w-0 rounded-lg bg-surface-sunken' : IMAGE_FRAME,
      )}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      {failed ? (
        <button
          type="button"
          className="absolute inset-0 text-sm text-secondary"
          onClick={() => {
            setAttempt((n) => n + 1)
            setFailed(false)
          }}
        >
          {t('Image unavailable or expired.')} {t('Retry')}
        </button>
      ) : (
        <button
          type="button"
          className="absolute inset-0 cursor-zoom-in"
          aria-label={t('Preview {name}', { name: fileName })}
          onClick={onOpen}
        >
          <img
            key={attempt}
            src={src}
            alt={fileName}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className={clsx(
              'absolute inset-0 size-full',
              compact ? 'object-cover' : 'object-contain',
            )}
            onError={() => {
              setFailed(true)
              onError?.()
            }}
          />
          {more > 0 && (
            <span className="absolute inset-0 grid place-items-center bg-black/50 text-xl font-medium text-white">
              +{more}
            </span>
          )}
        </button>
      )}
      <span className="pointer-events-none absolute right-2 top-2 flex max-w-[calc(100%-1rem)] flex-wrap rounded-xl bg-black/80 p-1 opacity-0 shadow-lg transition-opacity duration-150 group-hover/photo:pointer-events-auto group-hover/photo:opacity-100 group-has-[:focus-visible]/photo:pointer-events-auto group-has-[:focus-visible]/photo:opacity-100 motion-reduce:transition-none [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100">
        {source && (
          <a
            href={source}
            target="_blank"
            rel="noreferrer"
            title={t('Open source')}
            aria-label={t('Open source')}
            className={action}
            onClick={(e) => e.stopPropagation()}
          >
            <ExternalLink size={15} />
          </a>
        )}
        {!failed && typeof ClipboardItem !== 'undefined' && (
          <button
            type="button"
            className={action}
            title={t('Copy image')}
            aria-label={t('Copy image')}
            onClick={() => void copy()}
          >
            <Copy size={15} />
          </button>
        )}
        {onDownload && (
          <button
            type="button"
            className={action}
            title={t('Download')}
            aria-label={t('Download')}
            onClick={onDownload}
          >
            <Download size={15} />
          </button>
        )}
        {!failed && (
          <button
            type="button"
            className={action}
            title={t('Expand')}
            aria-label={t('Expand')}
            onClick={onOpen}
          >
            <Expand size={15} />
          </button>
        )}
      </span>
    </span>
  )
}

export function ImageGallery({
  images,
  onDownload,
  onError,
}: {
  images: ChatImage[]
  onDownload?: (index: number) => void
  onError?: () => void
}) {
  const [index, setIndex] = useState<number | null>(null)
  const save = (i: number) => {
    if (onDownload) return onDownload(i)
    void imageBlob(images[i].url)
      .then((blob) => {
        const link = document.createElement('a')

        link.href = URL.createObjectURL(blob)
        link.download = `image.${blob.type.slice(6)}`
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 30000)
      })
      .catch(() => toast.error(t('Could not download image')))
  }

  return (
    <>
      <span
        className={
          images.length > 1 ? 'grid w-[30rem] max-w-full grid-cols-2 gap-2' : 'block max-w-full'
        }
      >
        {images.slice(0, 4).map((image, i) => (
          <ImageTile
            key={`${String(i)}:${image.url}`}
            image={image}
            compact={images.length > 1}
            more={i === 3 ? images.length - 4 : 0}
            onOpen={() => setIndex(i)}
            onDownload={() => save(i)}
            onError={onError}
          />
        ))}
      </span>
      <ImageLightbox images={images} index={index} onIndexChange={setIndex} onDownload={save} />
    </>
  )
}
