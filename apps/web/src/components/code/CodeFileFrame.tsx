import { useQuery } from '@tanstack/react-query'
import { useLayoutEffect, useRef, useState } from 'react'

import { readAccountStorage, writeAccountStorage } from '../../app/accountStorage'
import { t } from '../../i18n'
import { workspaceBindingQueryKey, workspaceFiles } from '../../lib/projectWorkspace'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/menu'

import { CodeEditorMenu } from './CodeEditorMenu'
import { CodeExplorer } from './CodeExplorer'
import { CodeTreePane } from './CodeTreePane'
import { parentsOf } from './codeTreePaths'
import { ChevronRight, File, Folder, FolderTree } from './icons'

import type { ExplorerProps } from './CodeExplorer'
import type { ReactNode } from 'react'

function BrowseFolder({
  explorer,
  path,
  browse,
}: {
  explorer: ExplorerProps
  path: string
  browse: (folder: string) => void
}) {
  const [open, setOpen] = useState(false)
  const { teamId, sessionId, binding } = explorer
  const list = useQuery({
    queryKey: [...workspaceBindingQueryKey(teamId, sessionId, binding), 'files', path],
    queryFn: () => workspaceFiles(teamId, sessionId, path, binding),
    enabled: open,
    staleTime: 8000,
    retry: false,
  })

  return (
    <Menu open={open} onOpenChange={setOpen}>
      <MenuTrigger
        aria-label={t('Browse {folder}', { folder: path || binding.path.split('/').at(-1) || '/' })}
        className="flex h-6 items-center rounded px-0.5 text-tertiary hover:bg-state-hover"
      >
        <ChevronRight size={12} />
      </MenuTrigger>
      <MenuContent className="w-60">
        {list.isPending ? (
          <MenuItem disabled>{t('Loading files…')}</MenuItem>
        ) : list.isError ? (
          <MenuItem onClick={() => void list.refetch()} closeOnClick={false}>
            {t('Retry')}
          </MenuItem>
        ) : !list.data.entries.length ? (
          <MenuItem disabled>{t('This folder is empty')}</MenuItem>
        ) : (
          list.data.entries.map((entry) => {
            const item = path ? `${path}/${entry.name}` : entry.name
            const directory = entry.kind === 'directory'

            return (
              <MenuItem
                key={item}
                title={item}
                icon={directory ? <Folder /> : <File />}
                selected={item === explorer.selected}
                onClick={() => (directory ? browse(item) : explorer.onOpenFile(item))}
              >
                <span className="block truncate">{entry.name}</span>
              </MenuItem>
            )
          })
        )}
      </MenuContent>
    </Menu>
  )
}

function FileCrumbs({
  explorer,
  folder,
  browse,
}: {
  explorer: ExplorerProps
  folder: string
  browse: (path: string) => void
}) {
  const path = explorer.selected || folder
  const parts = path ? path.split('/') : []
  const project = explorer.binding.path.split('/').findLast(Boolean) ?? '/'
  const trail = useRef<HTMLElement>(null)

  useLayoutEffect(() => {
    const node = trail.current

    if (!node) return
    const reveal = () => {
      node.scrollLeft = node.scrollWidth
    }
    const observer = new ResizeObserver(reveal)

    observer.observe(node)
    reveal()

    return () => observer.disconnect()
  }, [path])

  return (
    <nav
      ref={trail}
      aria-label={t('File path')}
      className="min-w-0 flex-1 overflow-x-auto scrollbar-none"
    >
      <div className="flex w-max items-center whitespace-nowrap text-xs text-tertiary">
        {[project, ...parts].map((label, index) => {
          const segment = parts.slice(0, index).join('/')
          const last = index === parts.length

          if (last && explorer.selected)
            return (
              <span key={segment} title={path} className="px-1 font-medium text-main">
                {label}
              </span>
            )

          return (
            <span key={segment} className="flex items-center">
              <Button
                variant="plain"
                title={segment || explorer.binding.path}
                className="h-6 rounded px-1 hover:bg-state-hover hover:text-main aria-current:text-main"
                aria-current={last ? 'location' : undefined}
                onClick={() => browse(segment)}
              >
                {label}
              </Button>
              <BrowseFolder explorer={explorer} path={segment} browse={browse} />
            </span>
          )
        })}
      </div>
    </nav>
  )
}

const key = 'ngertiin.code.explorerOpen'

export function CodeFileFrame({
  explorer,
  active,
  actions,
  disabled,
  children,
}: {
  explorer: ExplorerProps
  active: boolean
  actions?: ReactNode
  disabled?: boolean
  children?: ReactNode
}) {
  const folder = explorer.folder ?? explorer.memory.folder ?? ''
  const [shown, setShown] = useState(() => readAccountStorage(key) !== 'false')
  const [narrow, setNarrow] = useState(false)
  const [overlay, setOverlay] = useState(false)
  const holder = useRef<HTMLDivElement>(null)
  const path = explorer.selected
  const tree = narrow ? overlay : shown
  const toggle = (open: boolean) => {
    if (narrow) setOverlay(open)
    else {
      writeAccountStorage(key, String(open))
      setShown(open)
    }
  }
  const browse = (value: string) => {
    explorer.setMemory((prev) => ({
      ...prev,
      folder: value,
      search: '',
      expanded: [...new Set([...(prev.expanded ?? []), ...(value ? parentsOf(`${value}/`) : [])])],
    }))
    explorer.onFolder?.(value)
    toggle(true)
  }

  useLayoutEffect(() => {
    const node = holder.current

    if (!node || !active) return
    const measure = () => setNarrow(node.clientWidth < 416)
    const observer = new ResizeObserver(measure)

    measure()
    observer.observe(node)

    return () => observer.disconnect()
  }, [active])

  const files = active && (
    <CodeExplorer
      {...explorer}
      folder={folder}
      onOpenFile={(file, ...args) => {
        setOverlay(false)
        explorer.onOpenFile(file, ...args)
      }}
    />
  )

  return (
    <div ref={holder} className="flex min-h-0 min-w-0 flex-1 flex-col text-xs text-secondary">
      {path && (
        <div className="code-panel-toolbar">
          <FileCrumbs explorer={explorer} folder={folder} browse={browse} />
          <CodeEditorMenu
            teamId={explorer.teamId}
            sessionId={explorer.sessionId}
            binding={explorer.binding}
            path={path}
            compact
            disabled={disabled}
          />
          {actions}
          <IconButton
            label={tree ? t('Hide file explorer') : t('Show file explorer')}
            icon={<FolderTree />}
            aria-pressed={tree}
            onClick={() => toggle(!tree)}
          />
        </div>
      )}
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {children}
        {!path ? files : tree && <CodeTreePane>{files}</CodeTreePane>}
      </div>
    </div>
  )
}
