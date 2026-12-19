import { ArrowUpRight, FileQuestion, RefreshCw, Server } from 'lucide-react'

import { Button } from '../components/ui/button'
import { t } from '../i18n'

/** A preview failure belongs to its file and source, not to unrelated chats. */
export function RuntimeFilesError({
  error,
  errorCode,
  filePath,
  source,
  onRetry,
  onOpenConversation,
}: {
  error: string
  errorCode?: string
  filePath: string
  source: { conversationTitle?: string; label: string; sessionId: string } | null
  onRetry: () => void
  onOpenConversation: (sessionId: string) => void
}) {
  return (
    <div
      role="status"
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 overflow-y-auto px-5 py-8 text-center [overflow-wrap:anywhere]"
    >
      <span className="files-card-icon px-corners flex size-14 items-center justify-center text-secondary [--px:4px]">
        <FileQuestion className="size-6" />
      </span>
      <div className="max-w-[280px]">
        <p className="text-[14px] font-semibold text-main">{t('Could not load runtime files')}</p>
        <p className="mt-1 text-[12.5px] leading-[18px] text-tertiary">{error}</p>
        {errorCode === 'forbidden_path' && (
          <p className="mt-2 text-[12.5px] leading-[18px] text-tertiary">
            {t(
              'Ask the source conversation to share a copy from its workspace, then open the new link.',
            )}
          </p>
        )}
      </div>
      <code className="files-crumb px-corners max-w-full px-2 py-1 font-mono text-[11.5px] text-secondary">
        {filePath}
      </code>
      {source && (
        <div className="files-card px-corners flex w-full max-w-[300px] items-center gap-3 p-2.5 text-left">
          <span className="files-card-icon px-corners flex size-9 shrink-0 items-center justify-center text-secondary">
            <Server className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            {source.conversationTitle && (
              <span className="block truncate text-[13px] font-medium text-main">
                {source.conversationTitle}
              </span>
            )}
            <span className="block truncate text-[11.5px] text-tertiary" title={source.label}>
              {source.label}
            </span>
          </span>
          <button
            type="button"
            aria-label={t('Open conversation')}
            title={t('Open conversation')}
            onClick={() => onOpenConversation(source.sessionId)}
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-secondary hover:bg-state-hover hover:text-main"
          >
            <ArrowUpRight className="size-4" />
          </button>
        </div>
      )}
      <Button size="sm" onClick={onRetry}>
        <RefreshCw className="size-3.5" />
        {t('Retry')}
      </Button>
    </div>
  )
}
