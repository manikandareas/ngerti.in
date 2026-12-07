import { ChevronRight, MoreHorizontal, Pencil, Shapes, Trash2 } from 'lucide-react'

import { Menu, MenuContent, MenuItem, MenuSubmenu, MenuTrigger } from '../../components/ui/menu'
import {
  MenuCheckboxItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSubmenuTrigger,
} from '../../components/ui/menu-extras'
import { t } from '../../i18n'

import { CategoryIcon } from './icons'
import { CATEGORY_OPTIONS } from './types'

import type { BoardColumnItem, ColumnCategory } from './types'

const ICON = 'h-3.5 w-3.5'
const chevron = <ChevronRight className={ICON} />

/** A column header's "…" menu. */
export function ColumnMenu({
  column,
  canDelete,
  disabled,
  onRename,
  onAutoStart,
  onCategory,
  onDelete,
}: {
  column: BoardColumnItem
  canDelete: boolean
  disabled?: boolean
  onRename: () => void
  onAutoStart: (next: boolean) => void
  onCategory: (category: ColumnCategory) => void
  onDelete: () => void
}) {
  return (
    <Menu>
      <MenuTrigger
        aria-label={t('Column options')}
        title={t('Column options')}
        className="rounded p-1 text-tertiary opacity-0 outline-none transition-opacity hover:bg-state-hover hover:text-primary focus-visible:opacity-100 group-hover:opacity-100 data-[popup-open]:bg-state-selected data-[popup-open]:opacity-100"
      >
        <MoreHorizontal className={ICON} />
      </MenuTrigger>
      <MenuContent align="end" className="w-56">
        <MenuItem icon={<Pencil className={ICON} />} onClick={onRename}>
          {t('Rename')}
        </MenuItem>
        <MenuSubmenu>
          <MenuSubmenuTrigger
            icon={<Shapes className={ICON} />}
            chevron={chevron}
            disabled={disabled}
          >
            {t('Status type')}
          </MenuSubmenuTrigger>
          <MenuContent alignOffset={-4} className="w-48">
            <MenuRadioGroup value={column.category} onValueChange={onCategory}>
              {CATEGORY_OPTIONS.map((option) => (
                <MenuRadioItem key={option.value} value={option.value}>
                  <span className="flex items-center gap-2">
                    <CategoryIcon category={option.value} />
                    {t(option.label)}
                  </span>
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuContent>
        </MenuSubmenu>
        <MenuCheckboxItem
          checked={column.auto_start}
          disabled={disabled}
          onCheckedChange={onAutoStart}
        >
          {t('Auto-start assigned Bot')}
        </MenuCheckboxItem>
        <MenuSeparator />
        <MenuItem
          destructive
          icon={<Trash2 className={ICON} />}
          disabled={disabled || !canDelete}
          onClick={onDelete}
        >
          {t('Delete column')}
        </MenuItem>
      </MenuContent>
    </Menu>
  )
}
