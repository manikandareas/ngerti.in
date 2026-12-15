import { useQuery } from '@tanstack/react-query'
import { useLayoutEffect, useRef, useState } from 'react'

import { atlasErrorInfo } from '../../../host/atlas/error'
import { t } from '../../i18n'
import { workspaceFile, workspaceBindingQueryKey } from '../../lib/projectWorkspace'
import { ReloadFile } from '../agent/summary/ReloadFile'
import { useWorkspaceFileEdit } from '../agent/summary/useWorkspaceFileEdit'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/menu'

import { CheckoutMedia, CheckoutPreview } from './CheckoutPreview'
import { CodeCopy } from './CodeCopy'
import { CodeFileFrame } from './CodeFileFrame'
import { CodeFileSearch } from './CodeFileSearch'
import { CodeSource } from './CodeSource'
import { Search, Link, RefreshCw, MoreHorizontal, View, Code, WrapText } from './icons'
import { unsavedCodeFiles } from './unsavedCodeFiles'
import { useSourceQuote } from './useSourceQuote'

import type { ExplorerProps } from './CodeExplorer'
import type { SourceEditor, SourceRange } from './CodeSource'
import type { CodeTab } from '../../app/workspace/code/codeTabs'
import type { WorkspaceBinding, WorkspaceFile } from '../../lib/projectWorkspace'

type Props = {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  path: string
  explorer: ExplorerProps
  tab: CodeTab
  active: boolean
  editKey: string
  onChange: (dirty: boolean) => void
  attach: (text: string) => void
  onScroll: (value: number) => void
}

export function CodeFile(props: Props) {
  const { teamId, sessionId, binding, path, active } = props
  const [initial, setInitial] = useState<WorkspaceFile>()
  const query = useQuery({
    queryKey: [...workspaceBindingQueryKey(teamId, sessionId, binding), 'file', path, 'preview'],
    queryFn: () => workspaceFile(teamId, sessionId, path, binding, true),
    enabled: active && !initial,
    refetchOnMount: 'always',
    retry: false,
    refetchOnWindowFocus: false,
  })

  if (!initial && query.isFetchedAfterMount && query.isSuccess && !query.isFetching)
    setInitial(query.data)

  if (!initial || initial.binary)
    return (
      <CodeFileFrame explorer={props.explorer} active={active}>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto p-3 text-xs text-secondary">
          {initial ? (
            active ? (
              <CheckoutMedia path={path} file={initial} />
            ) : null
          ) : query.isError ? (
            <div role="alert">
              <p>{atlasErrorInfo(query.error).message}</p>
              <Button size="sm" variant="ghost" onClick={() => void query.refetch()}>
                {t('Retry')}
              </Button>
            </div>
          ) : (
            t('Loading file…')
          )}
        </div>
      </CodeFileFrame>
    )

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
  explorer,
  attach,
  onChange,
  onScroll,
  reload,
}: Props & {
  initial: WorkspaceFile
  reload: () => Promise<WorkspaceFile | undefined>
}) {
  const editor = useRef<SourceEditor | null>(null)
  const [wrap, setWrap] = useState(true)
  const canPreview = /\.(md|markdown|html?)$/i.test(path)
  const [previewAt, setPreviewAt] = useState<number>()
  const preview = previewAt === (tab.reveal ?? 0)
  const [prior] = useState(() => unsavedCodeFiles.get(editKey))
  const [range, setRange] = useState<SourceRange>()
  const cursor = useRef(0)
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
  const changedOnDisk =
    prior !== undefined &&
    prior.file.revision !== initial.revision &&
    prior.file.revision === revision

  useLayoutEffect(() => {
    if (dirty || pending)
      unsavedCodeFiles.set(editKey, {
        text,
        file: { ...initial, text: savedText, revision: revision! },
        pending: pending ?? undefined,
        busy,
      })
    else unsavedCodeFiles.delete(editKey)
    onChange(dirty || Boolean(pending))
  }, [dirty, text, busy, revision, savedText, pending, editKey, initial, onChange])

  const { capture, quote, contentRef } = useSourceQuote({ path, text, preview, editor, attach })
  const startFind = () => {
    setPreviewAt(undefined)
    setMissing(false)
    setFind('')
    cursor.current = 0
  }
  const closeFind = () => {
    setFind(null)
    setRange(undefined)
    editor.current?.focus()
  }
  const match = (reverse: boolean) => {
    if (!find) return
    const term = find.toLowerCase(),
      source = text.toLowerCase()
    let index = reverse
      ? source.lastIndexOf(term, cursor.current - term.length - 1)
      : source.indexOf(term, cursor.current)

    if (index < 0) index = reverse ? source.lastIndexOf(term) : source.indexOf(term)
    setMissing(index < 0)
    if (index < 0) return
    cursor.current = index + term.length
    const start = index - text.lastIndexOf('\n', index - 1) - 1

    setRange({ line: text.slice(0, index).split('\n').length, start, end: start + term.length })
  }

  const actions = (
    <>
      {canPreview && (
        <IconButton
          label={preview ? t('Source') : t('Preview')}
          icon={preview ? <Code /> : <View />}
          aria-pressed={preview}
          onClick={() => {
            setFind(null)
            setPreviewAt(preview ? undefined : (tab.reveal ?? 0))
          }}
        />
      )}
      {!preview && (
        <IconButton
          label={wrap ? t('Disable word wrap') : t('Enable word wrap')}
          icon={<WrapText />}
          aria-pressed={wrap}
          onClick={() => setWrap(!wrap)}
        />
      )}
      <CodeCopy label={t('Copy contents')} value={text} />
      <ReloadFile
        edit={edit}
        reload={reload}
        label={t('Reload')}
        render={(requestReload, blocked) => (
          <Menu>
            <MenuTrigger
              className="code-menu-button"
              aria-label={t('File actions')}
              onPointerDown={capture}
              onKeyDown={capture}
            >
              <MoreHorizontal />
            </MenuTrigger>
            <MenuContent align="end" finalFocus={false}>
              <MenuItem icon={<Search />} onClick={startFind} hint="⌘F">
                {t('Find in file')}
              </MenuItem>
              <MenuItem icon={<Link />} onClick={quote}>
                {t('Quote selection or attach path')}
              </MenuItem>
              <MenuItem icon={<RefreshCw />} disabled={blocked} onClick={requestReload}>
                {t('Reload')}
              </MenuItem>
            </MenuContent>
          </Menu>
        )}
      />
      {initial.editable && (dirty || pending || busy) && (
        <Button className="shrink-0" size="sm" disabled={busy} onClick={() => void edit.save()}>
          {busy ? t('Saving…') : pending ? t('Check save') : t('Save')}
        </Button>
      )}
    </>
  )

  return (
    <CodeFileFrame
      explorer={explorer}
      active={active}
      actions={actions}
      disabled={dirty || Boolean(pending) || busy}
    >
      <div
        ref={contentRef}
        className="flex min-h-0 min-w-0 flex-1 flex-col text-xs text-secondary"
        onKeyDownCapture={(e) => {
          if (e.nativeEvent.isComposing) return
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
            e.preventDefault()
            e.stopPropagation()
            if (initial.editable && (dirty || pending) && !busy) void edit.save()
          }
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
            e.stopPropagation()
            e.preventDefault()
            startFind()
          }
          if (e.key === 'Escape' && find !== null) {
            e.stopPropagation()
            closeFind()
          }
        }}
      >
        {find !== null && (
          <div className="px-2 pb-1">
            <CodeFileSearch
              find={find}
              match={match}
              missing={missing}
              onChange={(value) => {
                setFind(value)
                setMissing(false)
                cursor.current = 0
              }}
              onClose={closeFind}
            />
          </div>
        )}
        {!initial.editable && <span className="px-3 pb-2 text-tertiary">{t('Read only')}</span>}
        {(error || changedOnDisk) && (
          <p role="alert" className="px-3 pb-2 text-status-warning">
            {error || t('The file changed on disk. Copy your edits or reload before saving.')}
          </p>
        )}
        {preview && <CheckoutPreview path={path} text={text} />}
        <div className={preview ? 'hidden' : 'flex min-h-0 min-w-0 flex-1'}>
          <CodeSource
            editorRef={editor}
            path={path}
            text={text}
            onChange={edit.setText}
            readOnly={!initial.editable || Boolean(pending) || busy}
            active={active && !preview}
            tab={tab}
            wrap={wrap}
            match={range}
            onScroll={onScroll}
          />
        </div>
      </div>
    </CodeFileFrame>
  )
}
