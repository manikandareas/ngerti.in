import { useMemo } from 'react'
import { useBlobSource } from './useBlobSource'
import { Streamdown } from 'streamdown'
import { FilePreviewFrame } from '../agent/artifacts/FilePreviewFrame'
import { t } from '../../i18n'
import type { WorkspaceFile } from '../../lib/projectWorkspace'

// Render Markdown without raw HTML, network image loads or link navigation.
// HTML shares the same scriptless, offline sandbox as received files.
export function CheckoutPreview({ path, text }: { path: string; text: string }) {
  if (/\.html?$/i.test(path))
    return (
      <FilePreviewFrame html={text} title={path} className="min-h-0 w-full flex-1 rounded-md" />
    )

  return (
    <div className="min-h-0 flex-1 overflow-auto p-3 text-sm leading-6 text-main [overflow-wrap:anywhere]">
      <Streamdown
        mode="static"
        lineNumbers={false}
        rehypePlugins={[]}
        components={{
          a: ({ children }) => <span className="underline">{children}</span>,
          img: ({ alt }) => <span>{alt ?? t('Image')}</span>,
          pre: ({ children }) => (
            <pre className="overflow-auto rounded-md bg-state-hover p-2">{children}</pre>
          ),
        }}
      >
        {text}
      </Streamdown>
    </div>
  )
}

export function CheckoutMedia({ path, file }: { path: string; file: WorkspaceFile }) {
  const preview = file.preview
  const source = useMemo(() => {
    if (!preview) return
    const bytes = Uint8Array.from(atob(preview.data), (c) => c.charCodeAt(0))

    return new Blob([bytes], { type: preview.mime })
  }, [preview])
  const media = useBlobSource(source)

  if (!preview)
    return (
      <p className="p-4 text-sm text-tertiary">
        {t('Binary file')} · {file.size.toLocaleString()} B
      </p>
    )
  if (preview.mime === 'application/pdf')
    return (
      <iframe
        title={path}
        ref={media}
        referrerPolicy="no-referrer"
        className="min-h-0 flex-1 border-0 bg-white"
      />
    )

  return (
    <div className="grid min-h-0 flex-1 place-items-center overflow-auto p-3">
      {preview.mime.startsWith('image/') ? (
        <img alt={path} className="max-h-full max-w-full object-contain" ref={media} />
      ) : preview.mime.startsWith('audio/') ? (
        <audio controls preload="metadata" ref={media} />
      ) : (
        <video
          controls
          playsInline
          preload="metadata"
          className="max-h-full max-w-full"
          ref={media}
        />
      )}
    </div>
  )
}
