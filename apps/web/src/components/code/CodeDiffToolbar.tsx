import { t } from '../../i18n'
import { IconButton } from '../ui/icon-button'
import {
  Menu,
  MenuContent,
  MenuTrigger,
  MenuItem,
  MenuSeparator,
  MenuSubmenu,
  MenuSubmenuTrigger,
} from '../ui/menu'

import { CodeDiffSource } from './CodeDiffSource'
import {
  Rows2,
  Columns2,
  CollapseAll,
  ExpandAll,
  RefreshCw,
  WrapText,
  Pilcrow,
  HideTests,
  FolderTree,
  MoreHorizontal,
  Search,
} from './icons'

import type { PatchOptions, GitChange } from '../../lib/projectWorkspace'
import type { WorkspaceChangesModel } from '../agent/summary/useWorkspaceChanges'

export type DiffView = {
  split: boolean
  wrap: boolean
  hideTests: boolean
  tree: boolean
  options: PatchOptions
}

export function DiffStats({ added, removed }: Pick<GitChange, 'added' | 'removed'>) {
  if (added == null && removed == null) return null

  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-mono text-xs tabular-nums">
      <span className="text-status-success">+{(added ?? 0).toLocaleString()}</span>
      <span className="text-status-danger">−{(removed ?? 0).toLocaleString()}</span>
    </span>
  )
}

export function CodeDiffToolbar({
  changes,
  files,
  view,
  update,
  tests,
  collapsed,
  toggleAll,
  search,
  refresh,
}: {
  changes: WorkspaceChangesModel
  files: GitChange[]
  view: DiffView
  update: (patch: Partial<DiffView>) => void
  tests: number
  collapsed: boolean
  toggleAll: () => void
  search: () => void
  refresh: () => void
}) {
  const { wrap, options, hideTests, tree, split } = view
  const ignore = options.whitespace === 'ignore'
  const wrapLabel = wrap ? t('Disable word wrap') : t('Enable word wrap')
  const spaceLabel = ignore ? t('Show whitespace changes') : t('Ignore whitespace changes')
  const testLabel = hideTests ? t('Show test files') : t('Hide test files')
  const whitespace = () =>
    update({ options: { ...options, whitespace: ignore ? undefined : 'ignore' } })
  const toggleWrap = () => update({ wrap: !wrap })
  const toggleTests = () => update({ hideTests: !hideTests })
  const busy = changes.diff.isFetching && !changes.diff.data
  const totals = files.reduce(
    (sum, file) => {
      sum.added += file.added ?? 0
      sum.removed += file.removed ?? 0

      return sum
    },
    { added: 0, removed: 0 },
  )

  return (
    <div className="code-panel-toolbar code-diff-toolbar">
      <CodeDiffSource changes={changes} />
      {files.length > 0 && <DiffStats {...totals} />}
      <div className="flex-1" />
      <IconButton
        size="sm"
        label={t('Refresh changes')}
        icon={<RefreshCw className={busy ? 'animate-spin' : ''} />}
        onClick={refresh}
      />
      <IconButton
        size="sm"
        label={collapsed ? t('Expand all files') : t('Collapse all files')}
        disabled={!files.length}
        icon={collapsed ? <ExpandAll /> : <CollapseAll />}
        onClick={toggleAll}
      />
      <div
        className="flex shrink-0 rounded-md bg-state-hover p-0.5"
        role="group"
        aria-label={t('Diff layout')}
      >
        <IconButton
          size="sm"
          label={t('Unified diff')}
          icon={<Rows2 />}
          aria-pressed={!split}
          onClick={() => update({ split: false })}
        />
        <IconButton
          size="sm"
          label={t('Split diff')}
          icon={<Columns2 />}
          aria-pressed={split}
          onClick={() => update({ split: true })}
        />
      </div>
      <div className="code-diff-options flex shrink-0 gap-0.5">
        <IconButton
          size="sm"
          label={wrapLabel}
          icon={<WrapText />}
          aria-pressed={wrap}
          onClick={toggleWrap}
        />
        <IconButton
          size="sm"
          label={spaceLabel}
          icon={<Pilcrow />}
          aria-pressed={ignore}
          onClick={whitespace}
        />
        {(tests > 0 || hideTests) && (
          <IconButton
            size="sm"
            label={testLabel}
            icon={<HideTests />}
            aria-pressed={hideTests}
            onClick={toggleTests}
          />
        )}
      </div>
      <IconButton
        size="sm"
        label={tree ? t('Hide file tree') : t('Show file tree')}
        icon={<FolderTree />}
        aria-pressed={tree}
        onClick={() => update({ tree: !tree })}
      />
      <Menu>
        <MenuTrigger className="code-menu-button" aria-label={t('Diff options')}>
          <MoreHorizontal />
        </MenuTrigger>
        <MenuContent align="end" finalFocus={false} className="w-56">
          <MenuItem icon={<Search size={15} />} onClick={search} hint="⌘F">
            {t('Find across changes')}
          </MenuItem>
          <MenuSubmenu>
            <MenuSubmenuTrigger>
              {t('Context lines')} · {options.context ?? '3'}
            </MenuSubmenuTrigger>
            <MenuContent side="left">
              {(['3', '12', '40', '100'] as const).map((context) => (
                <MenuItem
                  key={context}
                  selected={options.context === context}
                  onClick={() => update({ options: { ...options, context } })}
                >
                  {context}
                </MenuItem>
              ))}
            </MenuContent>
          </MenuSubmenu>
          <MenuSeparator />
          <MenuItem icon={<WrapText size={15} />} onClick={toggleWrap}>
            {wrapLabel}
          </MenuItem>
          <MenuItem icon={<Pilcrow size={15} />} onClick={whitespace}>
            {spaceLabel}
          </MenuItem>
          {(tests > 0 || hideTests) && (
            <MenuItem icon={<HideTests size={15} />} onClick={toggleTests}>
              {testLabel} ({tests})
            </MenuItem>
          )}
        </MenuContent>
      </Menu>
    </div>
  )
}
