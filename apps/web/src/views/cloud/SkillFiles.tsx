import { useEffect, useMemo, useState } from 'react'

import { api, parseAtlasError } from '../../api'
import { CheckoutPreview } from '../../components/code/CheckoutPreview'
import { CodeTree } from '../../components/code/CodeTree'
import { parentsOf } from '../../components/code/codeTreePaths'
import { Code, FolderTree, Trash, View } from '../../components/code/icons'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { formatBytes } from '../../grafana/format'
import { t } from '../../i18n'

import type { SkillScope, TeamSkillObject, TeamSkillObjectDetail } from '../../api'

type Preview = Pick<TeamSkillObjectDetail, 'text' | 'textTruncated'>
type Props = {
  files: TeamSkillObject[]
  prefix: string
  main: Preview | null
  store?: { teamId: string; scope: SkillScope }
  onDelete?: (key: string) => Promise<void>
}

function FileContent({
  file,
  main,
  store,
}: Pick<Props, 'main' | 'store'> & { file: TeamSkillObject }) {
  const [result, setResult] = useState<Preview | null>(main)
  const [failure, setFailure] = useState('')
  const [raw, setRaw] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const teamId = store?.teamId
  const scope = store?.scope
  const markdown = /\.(md|markdown)$/i.test(file.key)
  const text = result?.text

  useEffect(() => {
    if (main || !teamId || !scope) return
    let live = true

    void api
      .teamSkillsGetObject(teamId, file.key, scope)
      .then((detail) => {
        if (live) setResult(detail)
      })
      .catch((error: unknown) => {
        if (live) setFailure(parseAtlasError(error).message)
      })

    return () => {
      live = false
    }
  }, [teamId, scope, main, file.key, attempt])

  if (failure)
    return (
      <div role="alert" className="p-4 text-[13px] text-status-danger">
        {failure}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setFailure('')
            setAttempt(attempt + 1)
          }}
        >
          {t('Retry')}
        </Button>
      </div>
    )
  if (!result)
    return (
      <p role="status" className="p-4 text-secondary">
        {t('Loading…')}
      </p>
    )
  if (result.textTruncated || text == null || text.includes('\0') || text.includes('\uFFFD'))
    return (
      <p className="p-4 text-[13px] text-secondary">
        {result.textTruncated
          ? t('This file is too large to preview.')
          : t('Preview unavailable for this file.')}
      </p>
    )
  if (!text) return <p className="p-4 text-secondary">{t('Empty file')}</p>

  const body =
    markdown && !raw ? text.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '').trimStart() : text

  return (
    <>
      {markdown && (
        <Button
          variant="ghost"
          size="icon-sm"
          className="absolute right-2.5 top-2"
          aria-label={raw ? t('Preview') : t('View source')}
          title={raw ? t('Preview') : t('View source')}
          onClick={() => setRaw(!raw)}
        >
          {raw ? <View size={15} /> : <Code size={15} />}
        </Button>
      )}
      {markdown && !raw ? (
        <div className="flex min-h-0 flex-auto flex-col p-2 [&_h1]:text-[19px] [&_h2]:text-[16px] [&_h3]:text-[15px]">
          <CheckoutPreview path={file.key} text={body || text} />
        </div>
      ) : (
        <pre className="min-h-0 flex-auto overflow-auto whitespace-pre-wrap p-5 font-mono text-[12px] leading-5 scrollbar-thin [overflow-wrap:anywhere]">
          {body}
        </pre>
      )}
    </>
  )
}

export default function SkillFiles({ prefix, files, main, store, onDelete }: Props) {
  const [selection, select] = useState('SKILL.md')
  const [deleting, setDeleting] = useState(false)
  const { paths, folders, byPath } = useMemo(() => {
    const entries = new Map(files.map((file) => [file.key.slice(prefix.length), file]))
    const names = [...entries.keys()]
    const dirs = [...new Set(names.flatMap(parentsOf))]

    return { byPath: entries, folders: dirs, paths: [...dirs, ...names] }
  }, [files, prefix])
  const [expanded, setExpanded] = useState(() =>
    folders.filter((folder) => folder.split('/').length === 2),
  )
  const fallback = byPath.has('SKILL.md') ? 'SKILL.md' : byPath.keys().next().value
  const selected = byPath.has(selection) ? selection : fallback
  const file = selected && byPath.get(selected)

  if (!file) return <p className="text-[13px] text-secondary">{t('No files under this skill.')}</p>

  return (
    <div className="grid overflow-hidden rounded-2xl border border-line-control bg-surface-sheet @[570px]:grid-cols-[minmax(170px,26%)_minmax(0,1fr)]">
      <div className="flex min-h-0 min-w-0 flex-col border-b border-line-control bg-surface-canvas @[570px]:border-b-0 @[570px]:border-r">
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line-control/70 px-3 text-[13px] font-medium">
          <FolderTree size={15} className="text-secondary" />
          {t('Files')}
          <span className="font-normal tabular-nums text-tertiary">{files.length}</span>
        </div>
        <div className="flex max-h-52 min-h-0 flex-col p-1.5 @[570px]:max-h-none @[570px]:flex-1">
          <div
            className="flex min-h-0 flex-1 flex-col"
            style={{ minHeight: Math.min(paths.length, 8) * 24 }}
          >
            <CodeTree
              label={t('Skill files')}
              paths={paths}
              status={[]}
              selected={selected}
              expanded={expanded}
              onExpanded={setExpanded}
              compactPaths={false}
              onOpen={(path) => {
                if (byPath.has(path)) select(path)
              }}
            />
          </div>
        </div>
      </div>
      <div className="relative flex min-h-52 max-h-[clamp(320px,54vh,600px)] min-w-0 flex-col">
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line-control/70 pl-4 pr-10 text-xs">
          <span className="min-w-0 flex-1 truncate font-mono font-medium" title={selected}>
            {selected}
          </span>
          <span className="shrink-0 tabular-nums text-tertiary">{formatBytes(file.size)}</span>
          {onDelete && (
            <Button
              variant="ghost"
              size="icon-sm"
              className="shrink-0 enabled:hover:text-status-danger"
              aria-label={t('Delete {name}', { name: selected })}
              onClick={() => setDeleting(true)}
            >
              <Trash size={14} />
            </Button>
          )}
        </div>
        <FileContent
          key={`${file.key}:${file.etag}`}
          file={file}
          main={selected === 'SKILL.md' ? main : null}
          store={store}
        />
        {onDelete && deleting && (
          <ConfirmDialog
            open
            destructive
            title={t('Delete {name}', { name: selected })}
            description={t('This file will be removed from the skill. This cannot be undone.')}
            onConfirm={() => onDelete(file.key)}
            onClose={() => setDeleting(false)}
            confirmLabel={t('Delete')}
          />
        )}
      </div>
    </div>
  )
}
