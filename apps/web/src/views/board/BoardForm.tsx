import { ChevronRight, Columns3, FolderGit2, Hash, Lock, Users } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { MenuContent, MenuSubmenu } from '../../components/ui/menu'
import {
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuSubmenuTrigger,
} from '../../components/ui/menu-extras'
import { t } from '../../i18n'

import type { BoardProjectOption, BoardSummary, BoardVisibility } from './types'
import type { ReactNode } from 'react'

type BoardTemplate = 'standard' | 'simple' | 'empty'

const ICON = 'h-3.5 w-3.5'
const chevron = <ChevronRight className={ICON} />
const FIELD =
  'h-8 w-full min-w-0 rounded-md border border-line-control/70 bg-surface-sunken px-2.5 text-[13px] text-primary outline-none transition-colors placeholder:text-tertiary focus:border-line-active disabled:opacity-60'

/** A menu row naming a setting, its current value on the right, choices in a submenu. */
export function FilterSubmenu({
  icon,
  label,
  value,
  options,
  onChange,
  openOnHover = true,
}: {
  icon: ReactNode
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
  /** Set false inside form menus so hovering across rows doesn't steal input focus. */
  openOnHover?: boolean
}) {
  const current = options.find((option) => option.value === value)

  return (
    <MenuSubmenu>
      <MenuSubmenuTrigger
        icon={icon}
        chevron={chevron}
        openOnHover={openOnHover}
        className={!openOnHover ? 'hover:bg-state-hover' : undefined}
        onMouseEnter={
          !openOnHover
            ? (event) => {
                // Skip Base UI's submenu-trigger hover activation so pointer movement
                // across form rows never moves focus away from a focused text input.
                event.preventBaseUIHandler()
              }
            : undefined
        }
      >
        <span className="flex items-center justify-between gap-3">
          <span>{label}</span>
          {value !== 'all' && (
            <span className="max-w-[110px] truncate text-[12px] text-tertiary">
              {current?.label}
            </span>
          )}
        </span>
      </MenuSubmenuTrigger>
      <MenuContent alignOffset={-4} className="w-56">
        <MenuRadioGroup value={value} onValueChange={onChange}>
          {options.map((option) => (
            <MenuRadioItem key={option.value} value={option.value}>
              <span className="block truncate">{option.label}</span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </MenuSubmenu>
  )
}

/**
 * New board (no `board`) or a board's settings, laid out as the body of a
 * submenu: two fields, then settings as menu rows, then the one action.
 */
export function BoardForm({
  board,
  busy,
  projects,
  onSubmit,
}: {
  board: BoardSummary | null
  busy: boolean
  projects: BoardProjectOption[]
  onSubmit: (payload: Record<string, unknown>) => void
}) {
  const [name, setName] = useState(board?.name ?? '')
  const [description, setDescription] = useState(board?.description ?? '')
  const [visibility, setVisibility] = useState<BoardVisibility>(board?.visibility ?? 'team')
  const [template, setTemplate] = useState<BoardTemplate>('standard')
  const [prefix, setPrefix] = useState(board?.key_prefix ?? '')
  const [projectId, setProjectId] = useState(board?.default_project_id ?? '')
  const valid = name.trim() !== '' && (!board || prefix.length >= 2)

  function submit() {
    if (!valid || busy) return
    const shared = { name: name.trim(), default_project_id: projectId || null }

    onSubmit(
      board
        ? {
            ...shared,
            expected_revision: board.revision,
            key_prefix: prefix,
            description: description.trim() || null,
          }
        : {
            ...shared,
            visibility,
            template,
            ...(description.trim() ? { description: description.trim() } : {}),
          },
    )
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      // Typing and button activation belong to the form, not the menu's typeahead and arrow keys.
      onKeyDown={(e) => {
        const tag = (e.target as HTMLElement).tagName

        if (e.key !== 'Escape' && (tag === 'INPUT' || tag === 'BUTTON')) e.stopPropagation()
      }}
    >
      <div className="space-y-1.5 px-1.5 pb-1.5 pt-1">
        <input
          value={name}
          maxLength={80}
          disabled={busy}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('Board name')}
          aria-label={t('Board name')}
          className={FIELD}
        />
        <input
          value={description}
          maxLength={1000}
          disabled={busy}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={t('Description (optional)')}
          aria-label={t('Description')}
          className={FIELD}
        />
      </div>
      <MenuSeparator />
      {board ? (
        <label className="flex min-h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] text-main hover:bg-state-hover focus-within:bg-state-hover">
          <Hash className={`${ICON} shrink-0 text-tertiary`} />
          <span className="flex-1">{t('Key prefix')}</span>
          <input
            value={prefix}
            minLength={2}
            maxLength={8}
            disabled={busy}
            onChange={(e) => setPrefix(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
            aria-label={t('Ticket key prefix')}
            className="w-[9ch] bg-transparent text-right font-mono text-[12px] text-tertiary outline-none focus:text-primary focus-visible:shadow-none"
          />
        </label>
      ) : (
        <>
          <FilterSubmenu
            icon={visibility === 'private' ? <Lock className={ICON} /> : <Users className={ICON} />}
            label={t('Visibility')}
            value={visibility}
            onChange={(value) => setVisibility(value as BoardVisibility)}
            openOnHover={false}
            options={[
              { value: 'team', label: t('Team') },
              { value: 'private', label: t('Private') },
            ]}
          />
          <FilterSubmenu
            icon={<Columns3 className={ICON} />}
            label={t('Columns')}
            value={template}
            onChange={(value) => setTemplate(value as BoardTemplate)}
            openOnHover={false}
            options={[
              { value: 'standard', label: t('Standard') },
              { value: 'simple', label: t('Simple') },
              { value: 'empty', label: t('Minimal') },
            ]}
          />
        </>
      )}
      <FilterSubmenu
        icon={<FolderGit2 className={ICON} />}
        label={t('Project')}
        value={projectId}
        onChange={setProjectId}
        openOnHover={false}
        options={[
          { value: '', label: t('None') },
          ...projects.map((p) => ({ value: p.id, label: p.name })),
        ]}
      />
      <MenuSeparator />
      <div className="flex justify-end px-1.5 pb-1 pt-0.5">
        <Button size="sm" variant="primary" type="submit" disabled={busy || !valid}>
          {board ? t('Save') : t('Create board')}
        </Button>
      </div>
    </form>
  )
}
