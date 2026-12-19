import clsx from 'clsx'
import { useCallback, useContext, useEffect, useRef, useState } from 'react'

import { api } from '../../../api'

import { ChatMediaContext } from './chatMedia'
import { IMAGE_FRAME, ImageGallery } from './ImageGallery'
import { InlineVideo } from './InlineVideo'
import { AudioThumb } from './MediaPreview'
import { ImageAttachmentThumb, ImageLightbox } from './messageInline'
import { previewKind } from './transferDownloads'

import type { FileTransferFile, FileTransferGroup } from '../../../types'
import type { ReactNode } from 'react'

function previewFiles(group: FileTransferGroup) {
  return group.files
    .filter((f) => f.downloadUrl && previewKind(f))
    .map((f) => ({ ...f, groupId: group.groupId }))
}

// Inline previews for the images, videos and audio in a transfer group (or several,
// drawn as one row with one pager). Refresh aged presigned URLs on failure.
// `children` receives the names of
// the files actually previewed (null while resolving), so a card can list
// every other file as a row.
export function TransferPreviews({
  teamId,
  groupId,
  expected,
  imagesOnly,
  onDownload,
  alignEnd = false,
  channelId,
  children,
}: {
  teamId: string
  groupId: string | readonly string[]
  /** How many previews the group should have, drawn as empty boxes until resolved. */
  expected: number
  imagesOnly?: boolean
  /** Right-align the thumbnails, for files the user sent. */
  alignEnd?: boolean
  onDownload?: (file: FileTransferFile & { groupId: string }) => void
  /** A chat's files load through the chat, so every member sees them. */
  channelId?: string
  children?: (previewed: ReadonlySet<string> | null) => ReactNode
}) {
  const cache = useContext(ChatMediaContext)
  const groups = typeof groupId === 'string' ? groupId : groupId.join(',')
  const [files, setFiles] = useState<(FileTransferFile & { groupId: string })[] | null>(() => {
    const hits = groups.split(',').map((id) => cache?.peek({ teamId, groupId: id, channelId }))

    return hits.every(Boolean) ? hits.flatMap((group) => (group ? previewFiles(group) : [])) : null
  })
  const [preview, setPreview] = useState<number | null>(null)
  const resolvedAt = useRef(0)
  const resolve = useCallback(
    (refresh = false) => {
      resolvedAt.current = Date.now()
      let active = true

      void Promise.all(
        groups.split(',').map((id) => {
          const scope = { teamId, groupId: id, ...(channelId ? { channelId } : {}) }

          return (cache?.resolve(scope, refresh) ?? api.fileTransferResolve(scope))
            .then(previewFiles)
            .catch(() => [])
        }),
      ).then((resolved) => {
        if (active) setFiles(resolved.flat())
      })

      return () => {
        active = false
      }
    },
    [cache, teamId, groups, channelId],
  )

  useEffect(() => resolve(), [resolve])
  const rowClass = clsx('mb-2 flex flex-wrap gap-2', alignEnd && 'justify-end')

  if (files === null)
    return (
      <>
        <div className={rowClass}>
          {imagesOnly ? (
            expected === 1 ? (
              <span className={IMAGE_FRAME} />
            ) : (
              <span className="chat-gallery">
                <span className="aspect-video rounded-xl bg-surface-sunken" />
                <span className="chat-gallery-strip">
                  {Array.from({ length: Math.min(expected, 4) }, (_, i) => (
                    <span key={i} className="rounded-lg bg-surface-sunken" />
                  ))}
                </span>
              </span>
            )
          ) : (
            Array.from({ length: expected }, (_, i) => (
              <ImageAttachmentThumb key={i} size="md" fileName="" />
            ))
          )}
        </div>
        {children?.(null)}
      </>
    )
  // A link that fails right after resolving is broken, not expired: don't loop.
  const retry = () => {
    if (Date.now() - resolvedAt.current > 60_000) resolve(true)
  }
  const media = files.flatMap((f) => {
    const kind = previewKind(f)

    return f.downloadUrl
      ? [{ ...f, url: f.downloadUrl, video: kind === 'video', audio: kind === 'audio' }]
      : []
  })

  if (onDownload && media.length && media.every((f) => !f.audio && !f.video))
    return (
      <>
        <div className="mb-2">
          <ImageGallery images={media} onDownload={(i) => onDownload(media[i])} onError={retry} />
        </div>
        {children?.(new Set(media.map((f) => f.fileName)))}
      </>
    )

  return (
    <>
      {media.length > 0 && (
        <div className={rowClass}>
          {media.map((f, i) =>
            f.video ? (
              <InlineVideo
                key={f.url}
                name={f.fileName}
                url={f.url}
                download={onDownload && (() => onDownload(f))}
                onError={retry}
              />
            ) : f.audio ? (
              <AudioThumb key={f.id} name={f.fileName} onOpen={() => setPreview(i)} />
            ) : (
              <ImageAttachmentThumb
                key={f.id}
                size="md"
                url={f.url}
                fileName={f.fileName}
                onOpen={() => setPreview(i)}
                onError={retry}
              />
            ),
          )}
          <ImageLightbox
            images={media}
            index={preview}
            onIndexChange={setPreview}
            onDownload={onDownload && ((i) => onDownload(media[i]))}
          />
        </div>
      )}
      {children?.(new Set(media.map((f) => f.fileName)))}
    </>
  )
}
