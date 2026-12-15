import { t } from '../../i18n'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/menu'

import { CodeCopy } from './CodeCopy'
import { DiffStats } from './CodeDiffToolbar'
import { treeStatus } from './codeTreePaths'
import {
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Code,
  File,
  MoreHorizontal,
  Search,
  SquarePlus,
  SquareMinus,
} from './icons'

import type { useCodePatch } from './useCodePatch'
import type { GitChange } from '../../lib/projectWorkspace'

export type PatchHeader = { file: GitChange; open: boolean; toggle: () => void }

function ChangeMark({ status }: { status: string }) {
  const kind = treeStatus(status)

  if (kind === 'added' || kind === 'untracked')
    return <SquarePlus className="shrink-0 text-status-success" size={14} />
  if (kind === 'deleted') return <SquareMinus className="shrink-0 text-status-danger" size={14} />

  return (
    <span className="grid size-3.5 shrink-0 place-items-center rounded border border-current text-status-warning">
      <span className="size-1 rounded-full bg-current" />
    </span>
  )
}

export function PatchToolbar({
  file,
  open,
  toggle,
  panel,
  find,
  openFile,
}: PatchHeader & {
  panel?: ReturnType<typeof useCodePatch>
  find?: () => void
  openFile?: () => void
}) {
  const path = file.oldPath ? `${file.oldPath} → ${file.path}` : file.path

  return (
    <div className="code-patch-header group/patch sticky top-0 z-[1] flex h-8 min-w-0 items-center gap-1 bg-surface px-2 text-xs hover:bg-surface-sunken focus-within:bg-surface-sunken">
      <Button
        variant="plain"
        aria-label={
          open ? t('Collapse {path}', { path: file.path }) : t('Expand {path}', { path: file.path })
        }
        aria-expanded={open}
        onClick={toggle}
        title={path}
        className="flex h-full min-w-0 flex-1 items-center gap-2 rounded-md px-1 text-left"
      >
        {open ? (
          <ChevronDown size={14} className="shrink-0" />
        ) : (
          <ChevronRight size={14} className="shrink-0" />
        )}
        <ChangeMark status={file.status} />
        <span className="min-w-0 truncate text-main [direction:rtl]">
          <bdi dir="ltr">{path}</bdi>
        </span>
      </Button>
      {panel && (
        <div className="code-patch-actions flex shrink-0 items-center">
          <CodeCopy label={t('Copy file path')} small value={panel.path} />
          {openFile && (
            <IconButton size="sm" icon={<File />} label={t('Open file')} onClick={openFile} />
          )}
          <Menu>
            <MenuTrigger className="code-menu-button" aria-label={t('Patch actions')}>
              <MoreHorizontal />
            </MenuTrigger>
            <MenuContent align="end" finalFocus={false}>
              <MenuItem icon={<Search size={14} />} disabled={!panel.hunks.length} onClick={find}>
                {t('Find in patch')}
              </MenuItem>
              <MenuItem
                icon={<ChevronUp size={14} />}
                disabled={!panel.hunks.length}
                onClick={() => panel.navigate(panel.hunks, -1)}
              >
                {t('Previous hunk')}
              </MenuItem>
              <MenuItem
                icon={<ChevronDown size={14} />}
                disabled={!panel.hunks.length}
                onClick={() => panel.navigate(panel.hunks, 1)}
              >
                {t('Next hunk')}
              </MenuItem>
              <MenuItem icon={<Code size={14} />} onClick={() => panel.setHeaders(!panel.headers)}>
                {panel.headers ? t('Show formatted diff') : t('Show raw patch')}
              </MenuItem>
            </MenuContent>
          </Menu>
        </div>
      )}
      <span className="code-patch-stats flex shrink-0 pr-1 text-tertiary">
        {file.binary ? (
          t('Binary')
        ) : file.status.startsWith('?') && file.added == null ? (
          t('Untracked')
        ) : (
          <DiffStats {...file} />
        )}
      </span>
    </div>
  )
}
