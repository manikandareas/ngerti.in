import { useEffect, useRef, useState } from 'react'

import { atlasErrorInfo } from '../../../host/atlas/error'
import { t } from '../../i18n'
import { workspacePatch } from '../../lib/projectWorkspace'
import { Button } from '../ui/button'
import { Input } from '../ui/input'

import { patchLines } from './patchLines'
import { patchControl as control } from './useCodePatch'

import type { DiffSelection } from '../../lib/projectWorkspace'

type Match = { path: string; index: number; text: string }
export function ChangeSearch({
  teamId,
  sessionId,
  selection,
  paths,
  open,
}: {
  teamId: string
  sessionId: string
  selection: DiffSelection
  paths: string[]
  open: (match: Match, query: string) => void
}) {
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

    try {
      for (const path of paths.slice(0, 30)) {
        const result = await workspacePatch(teamId, sessionId, { ...selection, path }, abort.signal)

        if (abort.signal.aborted) return
        partial ||= result.truncated
        for (const line of patchLines(result.patch).lines) {
          if ((line.old || line.next) && line.text.toLowerCase().includes(term))
            matches.push({ path, index: line.index, text: line.text.slice(0, 160) })
          if (matches.length >= 100) break
        }
        setFound([...matches])
        if (matches.length >= 100) {
          partial = true
          break
        }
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
      if (request.current === abort) setBusy(false)
    }
  }
  const choose = (index: number) => {
    setCurrent(index)
    open(found[index], value.trim())
  }

  return (
    <div className="grid min-w-0 gap-1">
      <form
        className="flex flex-wrap items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault()
          void run()
        }}
      >
        <Input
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
            className={control}
            onClick={() => request.current?.abort()}
          >
            {t('Stop search')}
          </Button>
        ) : (
          <Button variant="plain" className={control} type="submit" disabled={!value.trim()}>
            {t('Find')}
          </Button>
        )}
        {Boolean(found.length) && (
          <>
            <Button
              variant="plain"
              type="button"
              className={control}
              onClick={() => choose(current <= 0 ? found.length - 1 : current - 1)}
            >
              {t('Previous')}
            </Button>
            <Button
              variant="plain"
              type="button"
              className={control}
              onClick={() => choose((current + 1) % found.length)}
            >
              {t('Next')}
            </Button>
          </>
        )}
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
