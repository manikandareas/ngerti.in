// The Files tab's open file: its name and actions over the production preview views.
import { clsx } from 'clsx'
import { ArrowLeft, Code, Copy, Download, ExternalLink, Eye, Loader2 } from 'lucide-react'
import { useState } from 'react'

import { toast } from '../../components/ui/toast'
import { Tooltip } from '../../components/ui/tooltip'
import { filePreviewKind } from '../../lib/filePreviews'
import { RuntimeContentPreview, RuntimeMediaPreview } from '../../views/runtimeFilePreviews'
import { copyLinkWithFeedback } from '../../lib/copyLink'

import { folderLabel, kindOf } from './fileKinds'
import { Empty } from './rows'

import type { ArtifactViewMode } from '../../components/agent/artifacts/ArtifactToolbar'
import type { useRuntimeFiles } from '../../hooks/useRuntimeFiles'

type Files = ReturnType<typeof useRuntimeFiles>

const iconButton =
  'flex size-7 shrink-0 items-center justify-center rounded-md text-secondary transition-colors hover:bg-state-hover hover:text-main'

export function FilePreview({
  files,
  folders,
  teamId,
}: {
  files: Files
  folders: string[]
  teamId: string
}) {
  const [downloading, setDownloading] = useState(false)
  const [opening, setOpening] = useState(false)
  const [view, setView] = useState<ArtifactViewMode>('preview')
  const { fileName, preview } = files
  const { Icon, label } = kindOf(fileName)
  const fullPath = `${files.path}/${fileName}`
  // Markdown and HTML read as documents; their source is one press away.
  const document = Boolean(preview && 'text' in preview && filePreviewKind(fileName))

  function body() {
    if (preview)
      return (
        <RuntimeContentPreview preview={preview} fileName={fileName} teamId={teamId} view={view} />
      )
    if (files.media) return <RuntimeMediaPreview media={files.media} fileName={fileName} />
    if (files.loading) return <Empty icon={<Loader2 className="animate-spin" />} title="Opening…" />

    return (
      <Empty
        icon={<Icon />}
        title={
          files.overLimit
            ? 'Too large to open'
            : files.tooLarge
              ? 'Too large to preview'
              : 'No preview'
        }
        note={
          files.overLimit
            ? 'Files can open media up to 100 MB.'
            : files.tooLarge
              ? 'Download it to open it on this computer.'
              : files.error
        }
      />
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-2 px-3 pt-3 pb-2">
        <Tooltip side="bottom" content="Back">
          <button
            type="button"
            aria-label="Back to folder"
            onClick={() => files.openFile('')}
            className={iconButton}
          >
            <ArrowLeft className="size-4" />
          </button>
        </Tooltip>
        <span className="ssr-icon flex size-8 shrink-0 items-center justify-center rounded-[10px] text-main">
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-medium text-main">{fileName}</p>
          <p className="truncate text-[11.5px] text-tertiary">
            {label} · in {folderLabel(folders, folders.length - 1)}
          </p>
        </div>
        {document && (
          <Tooltip side="bottom" content={view === 'preview' ? 'Show source' : 'Show preview'}>
            <button
              type="button"
              aria-label="Show source"
              aria-pressed={view === 'source'}
              onClick={() => setView(view === 'preview' ? 'source' : 'preview')}
              className={clsx(iconButton, 'aria-pressed:bg-state-selected aria-pressed:text-main')}
            >
              {view === 'preview' ? <Code className="size-3.5" /> : <Eye className="size-3.5" />}
            </button>
          </Tooltip>
        )}
        <Tooltip side="bottom" content="Copy path">
          <button
            type="button"
            aria-label="Copy path"
            onClick={() =>
              void copyLinkWithFeedback(fullPath, (value) => navigator.clipboard.writeText(value), {
                onSuccess: () => toast.success('Copied', fullPath),
                onError: () => toast.error('Could not copy the path'),
              })
            }
            className={iconButton}
          >
            <Copy className="size-3.5" />
          </button>
        </Tooltip>
        {/\.html?$/i.test(fileName) && !files.loading && (
          <Tooltip side="bottom" content="Open in browser">
            <button
              type="button"
              aria-label="Open in browser"
              disabled={opening}
              onClick={() => {
                setOpening(true)
                void files.openInBrowser().finally(() => setOpening(false))
              }}
              className={iconButton}
            >
              <ExternalLink className="size-3.5" />
            </button>
          </Tooltip>
        )}
        <Tooltip side="bottom" content="Download">
          <button
            type="button"
            aria-label="Download"
            disabled={downloading || files.loading || files.overLimit || !files.source}
            onClick={() => {
              setDownloading(true)
              void files.download().finally(() => setDownloading(false))
            }}
            className={iconButton}
          >
            <Download className="size-3.5" />
          </button>
        </Tooltip>
      </div>
      <div className="mx-3 mb-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl bg-[rgba(var(--color-text-base),0.04)]">
        {body()}
      </div>
    </div>
  )
}
