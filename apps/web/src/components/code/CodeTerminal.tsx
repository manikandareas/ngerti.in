import { clsx } from 'clsx'
import { lazy, Suspense, useRef, useState } from 'react'

import { t } from '../../i18n'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '../ui/popover'
import { AppSelect } from '../ui/select'

import { CodeEditorMenu } from './CodeEditorMenu'
import { CodeTerminalSessions } from './CodeTerminalSessions'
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
  const { terms, selected, setSelected, split, setSplit, add, show } = terminal
  const toolbar = useRef<HTMLDivElement>(null)
  const [optionsOpen, setOptionsOpen] = useState(false)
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
  const sessions = (
    <CodeTerminalSessions
      terminal={terminal}
      active={active}
      tabId={tabId}
      onSelect={() => setOptionsOpen(false)}
    />
  )
  const options = (
    <Popover open={optionsOpen} onOpenChange={setOptionsOpen}>
      <PopoverTrigger
        aria-label={t('Terminal options')}
        title={t('Terminal options')}
        render={
          <Button
            variant="plain"
            className={clsx(
              'flex h-6 min-w-6 items-center justify-center rounded-md text-secondary hover:bg-state-hover hover:text-primary aria-expanded:bg-state-selected',
              !tabId && 'border border-line-control/60 bg-surface',
              !tabId && !multiple && 'code-terminal-more',
            )}
          />
        }
      >
        {multiple ? (
          <span className="flex min-w-0 items-center gap-1 px-1.5 text-xs">
            <Terminal size={13} />
            <span className="max-w-28 truncate">
              {terms.find((term) => term.id === active)?.title}
            </span>
            <ChevronDown size={12} />
          </span>
        ) : (
          <MoreHorizontal size={15} />
        )}
      </PopoverTrigger>
      <PopoverContent align="end" side={tabId ? 'bottom' : 'top'} className="w-64 overflow-y-auto">
        <PopoverTitle className="truncate px-2 py-1.5 text-xs font-medium text-tertiary">
          {t('Terminal options')}
        </PopoverTitle>
        {!tabId && (
          <>
            {sessions}
            <div
              ref={setTools}
              className="flex min-w-0 items-center border-y border-line-control/60 px-2 empty:hidden"
            />
          </>
        )}
        {!tabId && (
          <div className="grid gap-1.5 border-b border-line-control px-2 py-2 text-xs">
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
        {!tabId && (
          <Button variant="plain" className="code-detail-row" onClick={() => show(false)}>
            <ChevronDown />
            {t('Hide terminal')}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  )

  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-1 flex-col"
      data-code-terminal
      data-drawer={!tabId || undefined}
      onKeyDownCapture={(event) => {
        if (tabId || (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')))
          return
        event.preventDefault()
        event.stopPropagation()
        setOptionsOpen(true)
      }}
    >
      <div
        ref={toolbar}
        className={clsx(
          'code-terminal-bar flex min-w-0 items-center gap-1',
          tabId ? 'shrink-0 px-2 py-1.5' : 'absolute right-2 top-2 z-10 max-w-[calc(100%-1rem)]',
        )}
        onContextMenu={(event) => {
          if (tabId || !event.currentTarget.contains(event.target as Node)) return
          event.preventDefault()
          setOptionsOpen(true)
        }}
      >
        {tabId && (
          <>
            {sessions}
            <div ref={setTools} className="flex min-w-0 flex-1 items-center justify-end" />
          </>
        )}
        {!tabId && options}
        <div
          role="group"
          aria-label={t('Terminal actions')}
          className="code-terminal-commands flex shrink-0 items-center overflow-hidden rounded-md border border-line-control/60 bg-surface text-secondary"
        >
          {tabId && options}
          {!tabId && (
            <>
              <IconButton
                size="sm"
                label={
                  split && !terminal.stacked ? t('Unsplit terminal') : t('Split left and right')
                }
                icon={<Columns2 />}
                aria-pressed={Boolean(split) && !terminal.stacked}
                onClick={() => splitPane(false)}
              />
              <IconButton
                size="sm"
                label={
                  split && terminal.stacked ? t('Unsplit terminal') : t('Split top and bottom')
                }
                icon={<Rows2 />}
                aria-pressed={Boolean(split) && terminal.stacked}
                onClick={() => splitPane(true)}
              />
              <IconButton
                size="sm"
                label={t('New terminal')}
                icon={<Plus />}
                onClick={() => {
                  if (add()) setSplit(undefined)
                }}
              />
            </>
          )}
          <IconButton
            size="sm"
            label={t('Close terminal')}
            icon={<Trash />}
            onClick={() => close(active)}
          />
        </div>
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
                drawerToolbar={tabId ? undefined : toolbar}
                tools={term.id === active ? tools : undefined}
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
