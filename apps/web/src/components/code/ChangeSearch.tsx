import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'

import { atlasErrorInfo } from '../../../host/atlas/error'
import { t } from '../../i18n'
import { workspaceBindingQueryKey, workspacePatch } from '../../lib/projectWorkspace'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { Input } from '../ui/input'

import { X, ChevronDown, ChevronUp } from './icons'
import { searchPatch } from './patchLines'

import type { DiffSelection, GitChange, PatchOptions, WorkspaceBinding } from '../../lib/projectWorkspace'

type Match = { path: string; index: number; text: string }
export function ChangeSearch({
  teamId,
  sessionId,
  binding,
  selection,
  files,
  options,
  close,
  open,
}: {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  selection: DiffSelection
  files: GitChange[]
  options: PatchOptions
  close: () => void
  open: (match: Match, query: string) => void
}) {
  const paths = useMemo(() => files.filter((file) => !file.binary).map((file) => file.path), [files])
  const client = useQueryClient()
  const [value, setValue] = useState('')
  const [found, setFound] = useState<Match[]>([])
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [current, setCurrent] = useState(-1)
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [])
  const run = async () => {
    const term = value.trim().toLowerCase()

    if (!term || busy) return
    const abort = new AbortController()

    request.current = abort
    setBusy(true)
    setStatus('')
    setFound([])
    setCurrent(-1)
    const matches: Match[] = []
    let partial = paths.length > 30

    const base = workspaceBindingQueryKey(teamId, sessionId, binding)
    const read = async (path: string) => {
      const source = { ...selection, path }

      if (selection.mode === 'commit' || selection.mode === 'run') {
        const cached = client.getQueryState<Awaited<ReturnType<typeof workspacePatch>>>([
          ...base,
          'patch',
          source,
          options,
        ])

        if (
          cached?.status === 'success' &&
          cached.data &&
          !cached.isInvalidated &&
          cached.fetchStatus === 'idle'
        )
          return cached.data
      }

      return workspacePatch(teamId, sessionId, { ...source, ...options }, abort.signal)
    }

    try {
      // Read ahead by two files, but publish matches and failures in file order.
      const files = paths.slice(0, 30)
      const load = (path: string) =>
        read(path).then(
          (result) => ({ result }),
          (error: unknown) => ({ error }),
        )
      const concurrency = 3
      const pending = files.slice(0, concurrency).map(load)

      for (const [index, path] of files.entries()) {
        const response = await pending.shift()

        if (!response || abort.signal.aborted) return
        if ('error' in response) throw response.error
        const result = response.result

        partial ||= result.truncated
        const previous = matches.length

        searchPatch(result.patch, term, (index, text) => {
          matches.push({ path, index, text: text.slice(0, 160) })

          return matches.length < 100
        })
        if (matches.length !== previous) setFound([...matches])
        if (matches.length >= 100) {
          partial = true
          break
        }
        if (index + concurrency < files.length) pending.push(load(files[index + concurrency]))
      }
      setStatus(
        partial
          ? t('Partial results · up to 30 files, 100 lines and 256 KiB per patch')
          : matches.length
            ? ''
            : t('No matches'),
      )
    } catch (reason) {
      if (!abort.signal.aborted) setStatus(atlasErrorInfo(reason).message)
    } finally {
      abort.abort()
      if (request.current === abort) setBusy(false)
    }
  }
  const choose = (index: number) => {
    setCurrent(index)
    open(found[index], value.trim())
  }

  return (
    <div
      className="grid min-w-0 shrink-0 gap-1 px-2 pb-1"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          close()
        }
      }}
    >
      <form
        className="flex flex-wrap items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault()
          void run()
        }}
      >
        <Input
          autoFocus
          data-code-search
          className="flex-1"
          value={value}
          placeholder={t('Find across changes')}
          aria-label={t('Find across changes')}
          maxLength={256}
          onChange={(e) => {
            request.current?.abort()
            setValue(e.target.value)
            setFound([])
            setCurrent(-1)
            setStatus('')
          }}
        />
        {busy ? (
          <Button
            variant="plain"
            type="button"
            className="px-2 py-1 rounded-md hover:bg-state-hover"
            onClick={(event) => {
              // Aborting can turn this same button back into a submit button before activation ends.
              event.preventDefault()
              request.current?.abort()
            }}
          >
            {t('Stop search')}
          </Button>
        ) : (
          <Button
            variant="plain"
            className="px-2 py-1 rounded-md hover:bg-state-hover"
            type="submit"
            disabled={!value.trim()}
          >
            {t('Find')}
          </Button>
        )}
        {Boolean(found.length) && (
          <>
            <IconButton
              size="sm"
              icon={<ChevronUp />}
              label={t('Previous match')}
              onClick={() => choose(current <= 0 ? found.length - 1 : current - 1)}
              type="button"
            />
            <IconButton
              size="sm"
              icon={<ChevronDown />}
              label={t('Next match')}
              onClick={() => choose((current + 1) % found.length)}
              type="button"
            />
          </>
        )}
        <IconButton size="sm" icon={<X />} label={t('Close find')} type="button" onClick={close} />
      </form>
      {status && <p role="status">{status}</p>}
      {found.length > 0 && (
        <div className="max-h-32 overflow-auto">
          {found.map((match, i) => (
            <Button
              variant="plain"
              key={i}
              className="block w-full truncate rounded px-2 py-1 text-left hover:bg-state-hover aria-current:bg-state-selected"
              aria-current={i === current}
              onClick={() => choose(i)}
            >
              {match.path} · {match.text}
            </Button>
          ))}
        </div>
      )}
    </div>
  )
}
