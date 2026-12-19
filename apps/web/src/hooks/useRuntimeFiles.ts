import { useEffect, useRef, useState } from 'react'
import { parseAtlasError } from '../api/errors.ts'
import { api } from '../api.ts'
import { toast } from '../components/ui/toast.ts'
import { t } from '../i18n/index.ts'
import { runtimeFilePreview } from '../lib/runtimeFileLink.ts'

import {
  isWarmFilesHit,
  loadedEntry,
  mediaKind,
  readFile,
  tooLargeError,
  transferMedia,
} from './runtimeFileMedia.ts'
import type { InitialConversation, LoadedRecord, Result, Source } from './runtimeFileMedia.ts'

export function useRuntimeFiles(
  teamId: string,
  conversationId: string | null | undefined,
  isActive: boolean,
  refreshKey: number,
  filePath = '/workspace/',
  messageId?: string,
  initialConversation?: InitialConversation | null,
) {
  const source = useRef<Source | null>(null)
  const loaded = useRef<LoadedRecord | null>(null)
  const preloadedRuntimeId = initialConversation?.runtimeId ?? undefined
  const preloadedRuntimeLabel = initialConversation?.runtimeLabel ?? undefined
  const preloadedTitle = initialConversation?.title ?? undefined
  const slash = filePath.lastIndexOf('/')
  const [path, setPath] = useState(filePath.slice(0, slash))
  const [fileName, setFileName] = useState(filePath.slice(slash + 1))
  const [retry, setRetry] = useState(0)
  const [result, setResult] = useState<Result>({
    source: null,
    directory: null,
    preview: null,
    loading: true,
  })

  useEffect(() => {
    if (!isActive) return
    if (
      source.current?.teamId !== teamId ||
      source.current?.sessionId !== conversationId ||
      source.current?.messageId !== messageId
    ) {
      source.current = null
      loaded.current = null
    }
    const targetKey = JSON.stringify([teamId, conversationId ?? '', messageId ?? '', path, fileName, filePath])
    const prev = loaded.current

    if (isWarmFilesHit(prev, targetKey, refreshKey, retry)) return
    let cancelled = false
    // A PDF is held as a blob URL; let it go with the preview.
    let blob: string | undefined
    const preserveExisting = Boolean(prev && prev.key === targetKey && prev.ok && !prev.hasBlob)

    async function load() {
      if (preserveExisting) {
        setResult((current) => ({ ...current, source: source.current ?? current.source, loading: true }))
      } else {
        setResult({ source: source.current, directory: null, preview: null, loading: true })
      }
      try {
        if (!source.current && conversationId) {
          const conversation =
            !messageId && preloadedRuntimeId
              ? {
                  runtimeId: preloadedRuntimeId,
                  runtimeLabel: preloadedRuntimeLabel,
                  title: preloadedTitle,
                }
              : messageId
                ? await api.agentGetConversationFileSource(conversationId, teamId, messageId)
                : await api.agentGetConversation(conversationId, teamId, { tail: 1 })

          if (cancelled) return
          if (!conversation.runtimeId) {
            toast.error(
              t('No runtime selected'),
              t('Select a runtime for this task, then refresh Files.'),
            )
            loaded.current = loadedEntry(targetKey, false, refreshKey, retry)
            setResult({ source: null, directory: null, preview: null, loading: false })

            return
          }
          source.current = {
            teamId,
            sessionId: conversationId,
            ...(messageId ? { messageId } : {}),
            ...('historical' in conversation && conversation.historical
              ? { historical: true }
              : {}),
            runtimeId: conversation.runtimeId,
            label: conversation.runtimeLabel || 'Runtime',
            conversationTitle: conversation.title ?? undefined,
          }
        }
        const target = source.current

        if (!target) return
        // Exactly one request owns the visible pane. Refresh reloads that same target.
        if (fileName) {
          const kind = mediaKind(fileName)
          // Images small enough still come inline; other media always streams.
          const inline =
            kind && kind !== 'image'
              ? null
              : await readFile(target, `${path}/${fileName}`, filePath).catch((error: unknown) => {
                  if (kind && tooLargeError(error)) return null
                  throw error
                })

          if (cancelled) return
          if (inline) {
            const preview = runtimeFilePreview(inline.file)

            if (!preview)
              toast.error(t('Preview unavailable'), t('This file format cannot be previewed.'))
            loaded.current = loadedEntry(targetKey, true, refreshKey, retry)
            setResult({ source: inline.shown, directory: null, preview, loading: false })
          } else if (kind) {
            const media = await transferMedia(target, `${path}/${fileName}`, kind, filePath)

            // The load owns a PDF's blob URL; one that lands after cleanup is let go here.
            if (cancelled) {
              if (kind === 'pdf') URL.revokeObjectURL(media.url)

              return
            }
            if (kind === 'pdf') blob = media.url
            const shown =
              'origin' in media.transfer && media.transfer.origin === 'this-computer'
                ? { ...target, label: t('This computer'), local: true }
                : target

            loaded.current = loadedEntry(targetKey, true, refreshKey, retry, kind === 'pdf')
            setResult({ source: shown, directory: null, preview: null, loading: false, media })
          }
        } else {
          const directory = await api.atlasListRuntimeFiles(
            target.teamId,
            target.runtimeId,
            target.sessionId,
            path,
          )

          if (!cancelled) {
            loaded.current = loadedEntry(targetKey, true, refreshKey, retry)
            setResult({ source: target, directory, preview: null, loading: false })
          }
        }
      } catch (error) {
        if (cancelled) return
        loaded.current = loadedEntry(targetKey, false, refreshKey, retry)
        const tooLarge = tooLargeError(error)
        const failure = parseAtlasError(error)
        const details = failure.details
        const local =
          details &&
          typeof details === 'object' &&
          'origin' in details &&
          details.origin === 'this-computer'
        // Media reached the transfer store, which refused it too.
        const overLimit = tooLarge && Boolean(mediaKind(fileName))

        setResult({
          source:
            local && source.current
              ? { ...source.current, label: t('This computer'), local: true }
              : source.current,
          directory: null,
          preview: null,
          loading: false,
          tooLarge: tooLarge && !overLimit,
          overLimit,
          error: tooLarge
            ? undefined
            : failure.code
              ? failure.message
              : t('This file could not be previewed.'),
          errorCode: failure.code,
        })
      }
    }

    void load()

    return () => {
      cancelled = true
      if (blob) URL.revokeObjectURL(blob)
    }
  }, [
    teamId,
    conversationId,
    messageId,
    isActive,
    path,
    fileName,
    filePath,
    refreshKey,
    retry,
    preloadedRuntimeId,
    preloadedRuntimeLabel,
    preloadedTitle,
  ])

  function navigate(nextPath: string) {
    setFileName('')
    setPath(nextPath)
  }

  const visible =
    result.source &&
    (result.source.teamId !== teamId ||
      result.source.sessionId !== conversationId ||
      result.source.messageId !== messageId)
      ? { source: null, directory: null, preview: null, loading: true }
      : result

  async function download() {
    const target = visible.source

    if (!target) return
    try {
      const file =
        visible.media?.transfer ??
        (await (
          !target.historical && filePath === `${path}/${fileName}`
            ? api.atlasTransferLinkedFile
            : api.atlasTransferRuntimeFile
        )(target.teamId, target.runtimeId, target.sessionId, `${path}/${fileName}`))
      const saved = await api.fileTransferDownloadOne({
        teamId: target.teamId,
        groupId: file.groupId,
        fileId: file.fileId,
        fileName: file.fileName,
      })

      if (saved.saved && saved.path) {
        const savedPath = saved.path

        toast.success(t('Saved'), file.fileName, {
          action: {
            label: t('Open in folder'),
            onClick: () => void api.fileTransferRevealInFolder(savedPath),
          },
        })
      }
    } catch (error) {
      toast.apiError(t('Download failed'), error)
    }
  }

  async function openInBrowser() {
    const target = visible.source

    if (!target) return
    try {
      await api.atlasOpenHtmlFile(
        Boolean(target.local),
        target.teamId,
        target.runtimeId,
        target.sessionId,
        `${path}/${fileName}`,
      )
    } catch (error) {
      toast.apiError(t('Could not open in browser'), error)
    }
  }

  return {
    ...visible,
    path,
    fileName,
    download,
    openInBrowser,
    navigate,
    openFile: setFileName,
    refresh: () => setRetry((value) => value + 1),
  }
}
