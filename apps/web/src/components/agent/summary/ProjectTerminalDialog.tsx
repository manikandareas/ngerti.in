import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { t } from '../../../i18n'
import { detachTerminal } from '../../../workspace-runtime-streams'
import { Search, SlidersHorizontal } from '../../code/icons'
import { Modal } from '../../Modal'
import { Button } from '../../ui/button'
import { InputGroupInput } from '../../ui/input-group'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../../ui/popover'

import { useProjectTerminal } from './useProjectTerminal'

import type { TerminalProps, ProjectTerminalProps } from './useProjectTerminal'

import '@xterm/xterm/css/xterm.css'

export function ProjectTerminalDialog({
  onClose,
  ...props
}: TerminalProps & { onClose: () => void }) {
  return (
    <Modal
      open
      onClose={onClose}
      closeOnBackdrop={false}
      title={t('Workspace terminal')}
      width={960}
      focusFirstControl={false}
    >
      <ProjectTerminal {...props} />
    </Modal>
  )
}
export function ProjectTerminal(props: ProjectTerminalProps) {
  const { path, servers = [], attach, openBrowser, drawerToolbar } = props
  const drawer = Boolean(drawerToolbar)
  const { host, terminalRef, id, inline, background, status, connected, selected, reconnect } =
    useProjectTerminal(props)
  const [find, setFind] = useState('')
  const lastMatch = useRef(-1)
  const search = () => {
    const term = terminalRef.current

    if (!term || !find) return
    const buffer = term.buffer.active

    for (let i = 1; i <= buffer.length; i++) {
      const row = (lastMatch.current + i) % buffer.length
      const index =
        buffer
          .getLine(row)
          ?.translateToString()
          .toLocaleLowerCase()
          .indexOf(find.toLocaleLowerCase()) ?? -1

      if (index >= 0) {
        lastMatch.current = row
        term.select(index, row, find.length)
        term.scrollToLine(Math.max(0, row - 2))

        return
      }
    }
  }

  const findInput = useRef<HTMLInputElement>(null)
  const connection = (
    <>
      <span
        role="status"
        className="mr-auto inline-flex min-w-0 items-center gap-1.5 truncate"
        title={`${status} · ${path}`}
      >
        <span
          className={
            connected === 'attached'
              ? 'size-1.5 shrink-0 rounded-full bg-status-success'
              : 'size-1.5 shrink-0 rounded-full bg-status-warning'
          }
        />
        <span className="truncate text-tertiary">
          {connected === 'attached' ? path.split('/').at(-1) : status}
        </span>
      </span>
      {(connected === 'detached' || connected === 'busy' || connected === 'failed') && (
        <Button
          variant="plain"
          className="rounded px-1.5 py-1 hover:bg-state-hover"
          onClick={reconnect}
        >
          {t('Reconnect')}
        </Button>
      )}
    </>
  )
  const selection = selected && attach && (
    <Button
      variant="plain"
      className="truncate rounded px-1.5 py-1 hover:bg-state-hover"
      onClick={() => attach(selected)}
    >
      {t('Attach selection')}
    </Button>
  )
  const tools = (
    <div
      className={
        props.tools
          ? 'flex h-7 min-w-0 flex-1 items-center gap-1 text-xs text-secondary'
          : 'flex h-6 min-w-0 shrink-0 items-center gap-1 text-xs text-secondary'
      }
    >
      {connection}
      {!drawer && selection}
      <Popover>
        <PopoverTrigger
          aria-label={t('Find output')}
          title={t('Find output')}
          render={
            <Button
              variant="plain"
              className="flex size-6 shrink-0 items-center justify-center rounded text-tertiary hover:bg-state-hover hover:text-primary"
            />
          }
        >
          <Search size={14} />
        </PopoverTrigger>
        <PopoverContent align="end" side="top" className="w-64" initialFocus={findInput}>
          <PopoverTitle className="sr-only">{t('Find output')}</PopoverTitle>
          <div className="flex items-center gap-2 px-1">
            <InputGroupInput
              ref={findInput}
              aria-label={t('Find output')}
              placeholder={t('Find output')}
              className="h-8 px-1"
              value={find}
              onChange={(e) => {
                setFind(e.target.value)
                lastMatch.current = -1
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) search()
              }}
            />
            <Button size="sm" variant="ghost" onClick={search} disabled={!find}>
              {t('Find')}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      <Popover>
        <PopoverTrigger
          aria-label={t('Terminal actions')}
          title={t('Terminal actions')}
          render={
            <Button
              variant="plain"
              className="flex size-6 shrink-0 items-center justify-center rounded text-tertiary hover:bg-state-hover hover:text-primary"
            />
          }
        >
          <SlidersHorizontal size={14} />
        </PopoverTrigger>
        <PopoverContent align="end" className="w-60">
          <PopoverTitle className="break-all px-2 py-1.5 text-xs text-tertiary">
            {path}
          </PopoverTitle>
          {selected && (
            <Button
              variant="plain"
              className="code-detail-row"
              onClick={() => void navigator.clipboard.writeText(selected)}
            >
              {t('Copy selection')}
            </Button>
          )}
          <Button
            variant="plain"
            className="code-detail-row"
            onClick={() => terminalRef.current?.clear()}
          >
            {t('Clear')}
          </Button>
          {connected === 'attached' && (
            <Button variant="plain" className="code-detail-row" onClick={() => detachTerminal(id)}>
              {t('Detach')}
            </Button>
          )}
        </PopoverContent>
      </Popover>
    </div>
  )

  const inlineClass = drawer
    ? 'relative flex min-h-0 min-w-0 flex-1 flex-col gap-1 p-1.5'
    : 'flex min-h-0 min-w-0 flex-1 flex-col gap-1 p-2'
  const hostClass = drawer ? 'min-h-0 flex-1 overflow-hidden' : 'min-h-0 flex-1 overflow-hidden p-1'

  return (
    <div
      className={inline ? inlineClass : 'grid gap-2 p-4'}
      style={inline ? { backgroundColor: background } : undefined}
      onFocusCapture={(event) => {
        if (host.current?.contains(event.target)) props.onActivate?.()
      }}
    >
      {inline && (props.tools ? createPortal(tools, props.tools) : !drawer && tools)}
      {drawer && connected !== 'attached' && (
        <div className="flex h-6 min-w-0 shrink-0 items-center gap-1 pr-28 text-xs text-secondary">
          {connection}
        </div>
      )}
      {drawer && selection && (
        <div className="absolute bottom-2 right-2 z-10 rounded-md border border-line-control bg-surface-raised text-xs text-secondary">
          {selection}
        </div>
      )}
      {inline && servers.length > 0 && connected === 'attached' && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
          {servers.map((url) => (
            <div key={url} className="flex items-center gap-1">
              {openBrowser ? (
                <Button
                  variant="plain"
                  className="hover:underline"
                  title={t('Open in Browser')}
                  onClick={() => openBrowser(url)}
                >
                  {url}
                </Button>
              ) : (
                <span>{url}</span>
              )}
              <Button
                variant="plain"
                className="text-tertiary"
                onClick={() => void navigator.clipboard.writeText(url)}
              >
                {t('Copy address')}
              </Button>
            </div>
          ))}
        </div>
      )}
      {!inline && (
        <>
          <p title={path} className="truncate text-xs text-secondary">
            {path}
          </p>
          <p role="status" className="text-xs text-secondary">
            {status}
          </p>
        </>
      )}
      <div
        ref={host}
        className={
          inline
            ? hostClass
            : 'h-[60vh] overflow-hidden rounded-lg border border-line-control bg-surface p-2'
        }
      />
      {!inline && (
        <p className="text-xs text-tertiary">
          {t(
            'Closing this terminal stops its process. It is connected to the selected task computer.',
          )}
        </p>
      )}
    </div>
  )
}
