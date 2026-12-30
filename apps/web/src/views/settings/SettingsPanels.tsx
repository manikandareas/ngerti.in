import clsx from 'clsx'
import { ChevronLeft, Menu, X } from 'lucide-react'
import { useCallback, useId, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { SettingsNav } from './SettingsNavPanel'

import type { ComponentProps, ReactNode } from 'react'

type Props = Omit<ComponentProps<typeof SettingsNav>, 'showSearch'> & { children: ReactNode }

// Keep the current sheet mounted when looking up a different setting. At
// phone widths it takes the full row, with the same navigation one tap away.
export function SettingsPanels({ children, onBack, onSelect, ...nav }: Props) {
  const [open, setOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const controls = useId()
  const showSearch = useCallback(() => {
    setOpen(true)
    requestAnimationFrame(() => panel.current?.querySelector('input')?.focus())
  }, [])

  function hide() {
    setOpen(false)
    if (toggle.current?.offsetWidth) toggle.current.focus()
  }
  function select(key: string, row?: string) {
    if (open) hide()
    onSelect(key, row)
  }

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onKeyDown={(event) => {
        if (
          event.defaultPrevented ||
          event.key !== 'Escape' ||
          !open ||
          !toggle.current?.offsetWidth
        )
          return
        event.preventDefault()
        hide()
      }}
    >
      <div className="flex shrink-0 items-center justify-between gap-2 px-2 pt-1 min-[720px]:hidden">
        <Button size="sm" variant="ghost" onClick={onBack}>
          <ChevronLeft size={14} />
          {t('Back to app')}
        </Button>
        <Button
          ref={toggle}
          size="sm"
          variant="ghost"
          aria-expanded={open}
          aria-controls={controls}
          onClick={open ? hide : showSearch}
        >
          {open ? <X size={14} /> : <Menu size={14} />}
          {t('Settings')}
        </Button>
      </div>
      <div className="flex min-h-0 flex-1">
        <div
          id={controls}
          ref={panel}
          className={clsx(
            'workspace-screen-enter min-h-0 shrink-0 max-[720px]:w-full min-[720px]:flex',
            open ? 'flex' : 'hidden',
          )}
        >
          <SettingsNav {...nav} onBack={onBack} onSelect={select} showSearch={showSearch} />
        </div>
        <main
          className={clsx(
            'min-h-0 min-w-0 flex-1 flex-col min-[720px]:flex',
            open ? 'hidden' : 'flex',
          )}
        >
          {children}
        </main>
      </div>
    </div>
  )
}
