import { unsavedCodeFiles } from './unsavedCodeFiles'
import { CodeEditorMenu } from './CodeEditorMenu'
import { useQuery } from '@tanstack/react-query'
import { useLayoutEffect, useRef, useState } from 'react'
import { atlasErrorInfo } from '../../../host/atlas/error'
import { CheckoutMedia, CheckoutPreview } from './CheckoutPreview'
import { t } from '../../i18n'
import { workspaceFile, workspaceBindingQueryKey } from '../../lib/projectWorkspace'
import { useWorkspaceFileEdit } from '../agent/summary/useWorkspaceFileEdit'
import { ReloadFile } from '../agent/summary/ReloadFile'
import { Button } from '../ui/button'
import type { WorkspaceBinding, WorkspaceFile } from '../../lib/projectWorkspace'
import type { CodeTab } from '../../app/workspace/code/codeTabs'

type Props = {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  path: string
  tab: CodeTab
  active: boolean
  editKey: string
  onChange: (dirty: boolean) => void
  attach: (text: string) => void
  onScroll: (value: number) => void
}

export function CodeFile(props: Props) {
  const { teamId, sessionId, binding, path, active } = props
  const query = useQuery({
    queryKey: [...workspaceBindingQueryKey(teamId, sessionId, binding), 'file', path, 'preview'],
    queryFn: () => workspaceFile(teamId, sessionId, path, binding, true),
    enabled: active,
    refetchOnMount: 'always',
    retry: false,
    refetchOnWindowFocus: false,
  })
  const [initial, setInitial] = useState<WorkspaceFile>()

  if (!initial && query.isFetchedAfterMount && query.isSuccess && !query.isFetching)
    setInitial(query.data)

  if (!initial && query.isError)
    return (
      <div role="alert" className="grid gap-3 p-4 text-sm text-secondary">
        <span>{atlasErrorInfo(query.error).message}</span>
        <Button size="sm" onClick={() => void query.refetch()}>
          {t('Retry')}
        </Button>
      </div>
    )
  if (!initial) return <div className="p-4 text-sm text-tertiary">{t('Loading file…')}</div>
  if (initial.binary) return <CheckoutMedia path={path} file={initial} />

  return (
    <CheckoutEditor
      {...props}
      initial={initial}
      reload={async () => (await query.refetch({ throwOnError: true })).data}
    />
  )
}

function CheckoutEditor({
  teamId,
  sessionId,
  binding,
  path,
  tab,
  active,
  editKey,
  initial,
  attach,
  onChange,
  onScroll,
  reload,
}: Props & {
  initial: WorkspaceFile
  reload: () => Promise<WorkspaceFile | undefined>
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const canPreview = /\.(md|markdown|html?)$/i.test(path)
  const [preview, setPreview] = useState(false)
  const [prior] = useState(() => unsavedCodeFiles.get(editKey))
  const [selection, setSelection] = useState({ start: 0, end: 0 })
  const [find, setFind] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)
  const edit = useWorkspaceFileEdit({
    teamId,
    sessionId,
    path,
    binding,
    file: prior?.file ?? initial,
    initialText: prior?.text,
    initialPending: prior?.pending,
  })
  const { text, dirty, revision, savedText, pending, busy, error } = edit
  const lastReveal = useRef<number | undefined>(undefined)
  const first = useRef(true)
  const changedOnDisk =
    prior && revision === prior.file.revision && prior.file.revision !== initial.revision

  useLayoutEffect(() => {
    if (dirty || pending)
      unsavedCodeFiles.set(editKey, {
        text,
        file: { ...initial, text: savedText, revision: revision! },
        pending: pending ?? undefined,
        busy,
      })
    else unsavedCodeFiles.delete(editKey)
    onChange(dirty || !!pending)
  }, [dirty, text, busy, revision, savedText, pending, editKey, initial, onChange])
  useLayoutEffect(() => {
    if (!active) return
    if (preview && tab.reveal !== lastReveal.current) {
      setPreview(false)

      return
    }
    if (!ref.current || preview) return
    const field = ref.current

    if (first.current && tab.scroll !== undefined) field.scrollTop = tab.scroll
    else if ((first.current || lastReveal.current !== tab.reveal) && tab.line) {
      const offset = offsetForLine(field.value, tab.line) + (tab.column ?? 1) - 1

      field.focus({ preventScroll: true })
      field.setSelectionRange(offset, offset)
      setSelection({ start: offset, end: offset })
      field.scrollTop = Math.max(0, (tab.line - 4) * 20)
    }
    lastReveal.current = tab.reveal
    first.current = false
  }, [active, tab.line, tab.column, tab.reveal, tab.scroll, preview])
  const quote = () => {
    const { start, end } = selection
    const line = text.slice(0, start).split('\n').length
    const last = text.slice(0, end).split('\n').length

    attach(
      start === end
        ? path
        : path +
            ':' +
            String(line) +
            (last !== line ? '-' + String(last) : '') +
            '\n' +
            text
              .slice(start, end)
              .split('\n')
              .map((s) => '> ' + s)
              .join('\n') +
            '\n',
    )
  }
  const match = (reverse: boolean) => {
    const field = ref.current

    if (!find || !field) return
    const term = find.toLowerCase(),
      source = text.toLowerCase()
    let index = reverse
      ? source.lastIndexOf(term, field.selectionStart - 1)
      : source.indexOf(term, field.selectionEnd)

    if (index < 0) index = reverse ? source.lastIndexOf(term) : source.indexOf(term)
    setMissing(index < 0)
    if (index < 0) return
    field.focus()
    field.setSelectionRange(index, index + term.length)
    setSelection({ start: index, end: index + term.length })
    field.scrollTop = Math.max(0, (source.slice(0, index).split('\n').length - 4) * 20)
  }

  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-2 px-3 pb-3 pt-2 text-xs text-secondary"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
          e.preventDefault()
          if (initial.editable && dirty && !busy) void edit.save()
        }
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
          e.stopPropagation()
          e.preventDefault()
          setPreview(false)
          setFind('')
        }
        if (e.key === 'Escape' && find !== null) {
          e.stopPropagation()
          setFind(null)
          ref.current?.focus()
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-1">
        <span className="mr-auto min-w-0 truncate" title={path}>
          {path.split('/').join(' › ')}
        </span>
        <CodeEditorMenu
          {...{ teamId, sessionId, binding, path }}
          compact
          disabled={dirty || !!pending || busy}
        />
        {canPreview && (
          <Button
            size="sm"
            aria-pressed={preview}
            onClick={() => {
              setFind(null)
              setPreview(!preview)
            }}
          >
            {preview ? t('Source') : t('Preview')}
          </Button>
        )}
        <Button size="sm" onClick={quote}>
          {selection.start === selection.end ? t('Attach path') : t('Quote selection')}
        </Button>
        <ReloadFile edit={edit} reload={reload} label={t('Reload')} />
        {initial.editable ? (
          <Button size="sm" disabled={busy || !dirty} onClick={() => void edit.save()}>
            {busy ? t('Saving…') : pending ? t('Check save') : t('Save')}
          </Button>
        ) : (
          <span>{t('Read only')}</span>
        )}
      </div>
      {find !== null && (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            match(false)
          }}
        >
          <input
            autoFocus
            className="min-w-0 flex-1 rounded-md border border-line-control bg-surface p-1.5"
            value={find}
            placeholder={t('Find in file')}
            onChange={(e) => {
              setFind(e.target.value)
              setMissing(false)
            }}
          />
          {missing && t('No matches')}
          <Button size="sm" type="button" onClick={() => match(true)}>
            {t('Previous')}
          </Button>
          <Button size="sm" type="submit">
            {t('Next')}
          </Button>
          <Button size="sm" type="button" onClick={() => setFind(null)}>
            {t('Done')}
          </Button>
        </form>
      )}
      {(error || changedOnDisk) && (
        <p role="alert">
          {error || t('The file changed on disk. Copy your edits or reload before saving.')}
        </p>
      )}
      {preview && <CheckoutPreview path={path} text={text} />}
      <textarea
        hidden={preview}
        ref={ref}
        aria-label={t('Workspace file content')}
        value={text}
        readOnly={!initial.editable || !!pending || busy}
        spellCheck={false}
        className="min-h-0 flex-1 resize-none overflow-auto whitespace-pre rounded-md bg-surface px-2 py-2 font-mono text-[12px] leading-5 text-main outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
        wrap="off"
        onChange={(e) => edit.setText(e.target.value)}
        onScroll={(e) => onScroll(e.currentTarget.scrollTop)}
        onSelect={(e) =>
          setSelection({ start: e.currentTarget.selectionStart, end: e.currentTarget.selectionEnd })
        }
      />
      <span>
        {t('Line')} {text.slice(0, selection.start).split('\n').length} ·{' '}
        {new TextEncoder().encode(text).byteLength.toLocaleString()} B
      </span>
    </div>
  )
}
function offsetForLine(text: string, line: number) {
  let offset = 0

  for (let i = 1; i < line; i++) {
    const next = text.indexOf('\n', offset)

    if (next === -1) return text.length
    offset = next + 1
  }

  return offset
}
