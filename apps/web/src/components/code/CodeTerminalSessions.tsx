import { clsx } from 'clsx'
import { useRef, useState } from 'react'

import { t } from '../../i18n'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { InputGroupInput } from '../ui/input-group'

import { Edit, Terminal } from './icons'

import type { useCodeTerminals } from './useCodeTerminals'

type Terminals = ReturnType<typeof useCodeTerminals>

function sessionLabel(term: Terminals['terms'][number]) {
  if (term.exit !== undefined) return `${term.title} · ${t('Exited')}`
  if (term.state === 'detached') return `${term.title} · ${t('Detached')}`
  if (term.state === 'expired') return `${term.title} · ${t('Expired')}`

  return term.title
}

export function CodeTerminalSessions({
  terminal,
  active,
  tabId,
  onSelect,
}: {
  terminal: Terminals
  active: string
  tabId?: string
  onSelect: () => void
}) {
  const { terms, selected, setSelected, split, setSplit, rename } = terminal
  const [renaming, setRenaming] = useState<string>()
  const returnFocus = useRef<string | undefined>(undefined)

  return (
    <div className={tabId ? 'min-w-0' : 'max-h-48 shrink-0 overflow-y-auto pb-1 scrollbar-thin'}>
      {terms
        .filter((term) => !tabId || term.id === tabId)
        .map((term) =>
          renaming === term.id ? (
            <InputGroupInput
              key={term.id}
              autoFocus
              aria-label={t('Terminal name')}
              defaultValue={term.title}
              maxLength={80}
              className="h-7 w-full rounded border border-line-focus bg-surface px-2 text-xs text-main"
              onFocus={(event) => event.currentTarget.select()}
              onBlur={(event) => {
                rename(term.id, event.currentTarget.value)
                setRenaming(undefined)
              }}
              onKeyDown={(event) => {
                event.stopPropagation()
                if (event.nativeEvent.isComposing) return
                if (event.key !== 'Enter' && event.key !== 'Escape') return
                event.preventDefault()
                returnFocus.current = term.id
                if (event.key === 'Escape') event.currentTarget.value = term.title
                event.currentTarget.blur()
              }}
            />
          ) : (
            <div
              key={term.id}
              className={clsx(
                'flex h-7 items-center rounded-md text-xs text-secondary hover:bg-state-hover',
                term.id === active && !tabId && 'bg-state-selected text-primary',
              )}
            >
              <Button
                variant="plain"
                className="flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-md px-2"
                ref={(button) => {
                  if (!button || returnFocus.current !== term.id) return
                  returnFocus.current = undefined
                  button.focus({ preventScroll: true })
                }}
                aria-pressed={term.id === active}
                title={term.id === active ? t('Double-click or press F2 to rename') : term.title}
                onKeyDown={(event) => {
                  if (event.key === 'F2') {
                    event.preventDefault()
                    setRenaming(term.id)
                  }
                }}
                onDoubleClick={() => setRenaming(term.id)}
                onClick={() => {
                  if (tabId || term.id === selected) return
                  if (split === term.id) setSplit(selected)
                  setSelected(term.id)
                  onSelect()
                }}
              >
                <Terminal size={14} className="shrink-0" />
                <span className="truncate">{sessionLabel(term)}</span>
              </Button>
              {!tabId && (
                <IconButton
                  size="sm"
                  label={t('Rename')}
                  icon={<Edit />}
                  onClick={() => setRenaming(term.id)}
                />
              )}
            </div>
          ),
        )}
    </div>
  )
}
