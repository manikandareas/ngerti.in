import { useRef, useState } from 'react'

import { checkoutPath } from '../../app/workspace/code/codeTabs'
import { t } from '../../i18n'
import { IconButton } from '../ui/icon-button'
import { Input } from '../ui/input'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../ui/menu'

import { Check, CollapseAll, FileSearch, MoreHorizontal, Plus, RefreshCw, X } from './icons'

type Props = {
  draft: string
  setDraft: (value: string) => void
  selected?: string
  folder: string
  loading: boolean
  expanded: boolean
  collapse: () => void
  refresh: () => void
  onSearch?: (query: string) => void
  focusTree: () => void
  openFirst: (keep: boolean) => void
  onCreate: (path: string) => void
}

export function CodeExplorerToolbar({
  draft,
  setDraft,
  selected,
  folder,
  loading,
  expanded,
  collapse,
  refresh,
  onSearch,
  focusTree,
  openFirst,
  onCreate,
}: Props) {
  const [name, setName] = useState<string>()
  const input = useRef<HTMLInputElement>(null)
  const clear = () => {
    setDraft('')
    input.current?.focus()
  }
  const actions = [
    ...(onSearch
      ? [
          {
            label: t('Search project content'),
            icon: <FileSearch />,
            onClick: () => onSearch(draft.trim()),
          },
        ]
      : []),
    ...(!draft
      ? [
          { label: t('New file'), icon: <Plus />, onClick: () => setName('') },
          {
            label: t('Collapse all folders'),
            icon: <CollapseAll />,
            disabled: !expanded,
            onClick: collapse,
          },
        ]
      : []),
  ]

  return (
    <>
      <div className="flex h-9 shrink-0 items-center gap-1 px-2">
        <IconButton
          className="code-explorer-shortcut"
          label={t('Refresh workspace files')}
          size="sm"
          icon={<RefreshCw className={loading ? 'animate-spin' : ''} />}
          onClick={refresh}
        />
        <Input
          ref={input}
          type="text"
          data-code-search={selected ? undefined : ''}
          placeholder={t('Search files')}
          aria-label={t('Find workspace files')}
          maxLength={200}
          value={draft}
          className="code-search-field flex-1"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Escape' && draft) {
              e.stopPropagation()
              clear()
            }
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              focusTree()
            }
            if (e.key === 'Enter') openFirst(e.shiftKey)
          }}
        />
        {draft && <IconButton label={t('Clear search')} size="sm" icon={<X />} onClick={clear} />}
        {actions.map((action) => (
          <IconButton key={action.label} className="code-explorer-shortcut" size="sm" {...action} />
        ))}
        <Menu>
          <MenuTrigger
            aria-label={t('File explorer options')}
            className="code-menu-button code-explorer-overflow"
          >
            <MoreHorizontal />
          </MenuTrigger>
          <MenuContent align="end" finalFocus={false}>
            {actions.map(({ label, ...action }) => (
              <MenuItem key={label} {...action}>
                {label}
              </MenuItem>
            ))}
            <MenuItem icon={<RefreshCw />} onClick={refresh}>
              {t('Refresh workspace files')}
            </MenuItem>
          </MenuContent>
        </Menu>
      </div>
      {name !== undefined && (
        <form
          className="flex items-center gap-1 px-2 pb-2"
          onSubmit={(e) => {
            e.preventDefault()
            const path = (folder ? `${folder}/` : '') + name.trim()

            if (!checkoutPath(path)) return
            onCreate(path)
            setName(undefined)
          }}
        >
          <Input
            autoFocus
            aria-label={t('New file name')}
            value={name}
            placeholder={folder ? `${folder}/file.ts` : 'file.ts'}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation()
                setName(undefined)
              }
            }}
          />
          <IconButton
            size="sm"
            type="submit"
            label={t('Create')}
            icon={<Check />}
            disabled={!checkoutPath(name.trim())}
          />
          <IconButton
            label={t('Cancel')}
            size="sm"
            icon={<X />}
            onClick={() => setName(undefined)}
          />
        </form>
      )}
    </>
  )
}
