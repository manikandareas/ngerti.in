import { clsx } from 'clsx'
import { lazy, Suspense, useRef, useState } from 'react'

import { t } from '../../i18n'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { InputGroupInput } from '../ui/input-group'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../ui/popover'
import { AppSelect } from '../ui/select'

import { CodeEditorMenu } from './CodeEditorMenu'
import {
  Columns2,
  PanelRightOpen,
  PanelBottomOpen,
  Plus,
  Trash,
  ChevronDown,
  Rows2,
  MoreHorizontal,
  Terminal,
} from './icons'

import type { useCodeTerminals } from './useCodeTerminals'
import type { WorkspaceBinding } from '../../lib/projectWorkspace'

const ProjectTerminal = lazy(() =>
  import('../agent/summary/ProjectTerminalDialog').then((module) => ({
    default: module.ProjectTerminal,
  })),
)

export function CodeTerminal({
  teamId,
  sessionId,
  binding,
  terminal,
  tabId,
  attach,
  move,
  close,
  openBrowser,
}: {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  terminal: ReturnType<typeof useCodeTerminals>
  openBrowser?: (url: string) => void
  tabId?: string
  attach: (text: string) => void
  move: (id: string) => void
  close: (id: string) => void
}) {
  const { terms, selected, setSelected, split, setSplit, add, rename, show } = terminal
  const [renaming, setRenaming] = useState<string>()
  const returnFocus = useRef<string | undefined>(undefined)
  const [tools, setTools] = useState<HTMLDivElement | null>(null)
  const active = tabId ?? selected
  const rows = terms.filter((term) => term.id === active || (!tabId && term.id === split))

  if (!active || !rows.length) return null

  const multiple = !tabId && terms.length > 1
  const splitPane = (stacked: boolean) => {
    if (split) {
      if (terminal.stacked === stacked) setSplit(undefined)
    } else if (add()) setSplit(active)
    terminal.setStacked(stacked)
  }
  const commands = (
    <div className="code-terminal-commands flex shrink-0 items-center rounded-lg border border-line-control/60 bg-surface-sheet p-0.5 text-secondary">
      {!tabId && (
        <>
          <IconButton
            size="sm"
            label={split && !terminal.stacked ? t('Unsplit terminal') : t('Split terminal')}
            icon={<Columns2 />}
            aria-pressed={Boolean(split) && !terminal.stacked}
            onClick={() => splitPane(false)}
          />
          <IconButton
            size="sm"
            label={split && terminal.stacked ? t('Unsplit terminal') : t('Split vertically')}
            icon={<Rows2 />}
            aria-pressed={Boolean(split) && terminal.stacked}
            onClick={() => splitPane(true)}
          />
          <IconButton
            size="sm"
            label={t('New terminal')}
            icon={<Plus />}
            onClick={() => {
              setSplit(undefined)
              add()
            }}
          />
        </>
      )}
      <Popover>
        <PopoverTrigger
          aria-label={t('Terminal options')}
          title={t('Terminal options')}
          render={
            <Button
              variant="plain"
              className="flex size-6 items-center justify-center rounded-md text-tertiary hover:bg-state-hover hover:text-primary aria-expanded:bg-state-selected"
            />
          }
        >
          <MoreHorizontal size={15} />
        </PopoverTrigger>
        <PopoverContent align="end" className="w-60">
          <PopoverTitle className="truncate px-2 py-1.5 text-xs font-medium text-tertiary">
            {t('Terminal options')}
          </PopoverTitle>
          {!tabId && (
            <div className="grid gap-1.5 border-b border-line-control px-2 pb-2 text-xs">
              {t('Shell for new terminals')}
              <AppSelect
                ariaLabel={t('Shell for new terminals')}
                value={terminal.shell}
                size="sm"
                onValueChange={terminal.setShell}
                options={['sh', 'bash', 'zsh'].map((value) => ({ label: value, value }))}
              />
            </div>
          )}
          <Button variant="plain" className="code-detail-row" onClick={() => move(active)}>
            {tabId ? <PanelBottomOpen /> : <PanelRightOpen />}
            {tabId ? t('Move to drawer') : t('Move to workspace')}
          </Button>
          <CodeEditorMenu {...{ teamId, sessionId, binding }} card />
        </PopoverContent>
      </Popover>
      <IconButton
        size="sm"
        label={t('Close terminal')}
        icon={<Trash />}
        onClick={() => close(active)}
      />
      {!tabId && (
        <IconButton
          size="sm"
          label={t('Hide terminal')}
          icon={<ChevronDown />}
          onClick={() => show(false)}
        />
      )}
    </div>
  )

  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-1 flex-col"
      data-code-terminal
      data-multiple={multiple || undefined}
    >
      <div className="code-terminal-bar flex min-w-0 shrink-0 items-center gap-1 px-2 py-1.5">
        <div
          className={clsx(
            'code-terminal-sessions flex min-w-0 items-center gap-1 overflow-x-auto scrollbar-none',
            multiple && 'flex-1',
          )}
        >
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
                  className="w-28 rounded border border-line-focus bg-surface px-2 py-1 text-xs text-main"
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
                <Button
                  variant="plain"
                  type="button"
                  key={term.id}
                  className={clsx(
                    'flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-xs text-secondary hover:bg-state-hover',
                    term.id === active && multiple && 'bg-state-selected text-primary',
                  )}
                  ref={(button) => {
                    if (!button || returnFocus.current !== term.id) return
                    returnFocus.current = undefined
                    button.focus({ preventScroll: true })
                  }}
                  aria-pressed={term.id === active}
                  title={t('Double-click or press F2 to rename')}
                  onKeyDown={(e) => {
                    if (e.key === 'F2') {
                      e.preventDefault()
                      setRenaming(term.id)
                    }
                  }}
                  onDoubleClick={() => setRenaming(term.id)}
                  onClick={(event) => {
                    event.currentTarget.focus({ preventScroll: true })
                    if (split === term.id) setSplit(selected)
                    setSelected(term.id)
                  }}
                >
                  <Terminal size={14} className="shrink-0" />
                  <span className="truncate">
                    {term.title}
                    {term.exit !== undefined
                      ? ` · ${t('Exited')}`
                      : term.state === 'detached'
                        ? ` · ${t('Detached')}`
                        : term.state === 'expired'
                          ? ` · ${t('Expired')}`
                          : ''}
                  </span>
                </Button>
              ),
            )}
        </div>
        {!multiple && (
          <div ref={setTools} className="flex min-w-0 flex-1 items-center justify-end" />
        )}
        {commands}
      </div>
      <div
        className={clsx(
          'flex min-h-0 min-w-0 flex-1 divide-line-control',
          terminal.stacked ? 'flex-col divide-y' : 'divide-x',
        )}
      >
        {rows.map((term) =>
          term.exit !== undefined ? (
            <div key={term.id} className="min-w-0 flex-1 overflow-auto p-3 text-xs text-secondary">
              {term.output && (
                <pre className="select-text whitespace-pre-wrap break-words font-mono">
                  {term.output}
                </pre>
              )}
              <p className="mt-2 font-medium">
                {term.exit === -1
                  ? t('Terminal ended')
                  : `${t('Terminal exited')} · ${String(term.exit)}`}
              </p>
            </div>
          ) : (
            <Suspense
              key={term.id}
              fallback={<p className="p-2 text-xs text-secondary">{t('Connecting…')}</p>}
            >
              <ProjectTerminal
                tools={multiple ? undefined : tools}
                teamId={teamId}
                sessionId={sessionId}
                binding={binding}
                path={binding.path}
                terminalId={term.id}
                servers={term.servers}
                repository={term.repository}
                reconnect={term.reconnect}
                shell={term.shell}
                projectRevision={term.projectRevision}
                actionId={term.actionId}
                openBrowser={openBrowser}
                attach={attach}
                active={term.id === active}
                onActivate={() => {
                  if (tabId || term.id === selected) return
                  if (term.id === split) setSplit(selected)
                  setSelected(term.id)
                }}
              />
            </Suspense>
          ),
        )}
      </div>
    </div>
  )
}
