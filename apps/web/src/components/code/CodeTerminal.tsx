import type { useCodeTerminals } from './useCodeTerminals'
import { CodeEditorMenu } from './CodeEditorMenu'
import { lazy, Suspense, useRef, useState } from 'react'
import { Columns2, PanelRightOpen, PanelBottomOpen, Plus, X, ChevronDown } from './icons'
import { clsx } from 'clsx'
import { t } from '../../i18n'
import { IconButton } from '../ui/icon-button'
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
  const active = tabId ?? selected
  const rows = terms.filter((term) => term.id === active || (!tabId && term.id === split))

  if (!active || !rows.length) return null

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-code-terminal>
      <div className="flex h-9 shrink-0 items-center gap-1 px-2">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {terms
            .filter((term) => !tabId || term.id === tabId)
            .map((term) =>
              renaming === term.id ? (
                <input
                  key={term.id}
                  autoFocus
                  aria-label={t('Terminal name')}
                  defaultValue={term.title}
                  maxLength={80}
                  className="min-w-28 rounded border border-line-focus bg-surface px-2 py-1 text-xs text-main"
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
                <button
                  type="button"
                  key={term.id}
                  className={clsx(
                    'flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs text-secondary hover:bg-state-hover',
                    term.id === active && 'bg-state-selected',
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
                  {term.title}
                  {term.exit !== undefined
                    ? ' · ' + t('Exited')
                    : term.state === 'detached'
                      ? ' · ' + t('Detached')
                      : term.state === 'expired'
                        ? ' · ' + t('Expired')
                        : ''}
                </button>
              ),
            )}
        </div>
        {!tabId && (
          <>
            <select
              aria-label={t('Shell for new terminals')}
              value={terminal.shell}
              onChange={(event) => terminal.setShell(event.target.value)}
              className="max-w-20 rounded bg-transparent text-xs text-secondary"
            >
              {['sh', 'bash', 'zsh'].map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
            <IconButton
              label={t('New terminal')}
              size="sm"
              icon={<Plus />}
              onClick={() => {
                setSplit(undefined)
                add()
              }}
            />
            <IconButton
              label={split ? t('Unsplit terminal') : t('Split terminal')}
              size="sm"
              icon={<Columns2 />}
              onClick={() => {
                if (split) setSplit(undefined)
                else if (add()) setSplit(active)
              }}
            />
          </>
        )}
        <IconButton
          label={tabId ? t('Move to drawer') : t('Move to workspace')}
          size="sm"
          icon={tabId ? <PanelBottomOpen /> : <PanelRightOpen />}
          onClick={() => move(active)}
        />
        {!tabId && (
          <IconButton
            label={t('Hide terminal')}
            size="sm"
            icon={<ChevronDown />}
            onClick={() => show(false)}
          />
        )}
        <CodeEditorMenu {...{ teamId, sessionId, binding }} compact />
        <IconButton
          label={t('Close terminal')}
          size="sm"
          icon={<X />}
          onClick={() => close(active)}
        />
      </div>
      <div className="flex min-h-0 flex-1 divide-x divide-line-control">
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
                  : t('Terminal exited') + ' · ' + String(term.exit)}
              </p>
            </div>
          ) : (
            <Suspense
              key={term.id}
              fallback={<p className="p-2 text-xs text-secondary">{t('Connecting…')}</p>}
            >
              <ProjectTerminal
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
              />
            </Suspense>
          ),
        )}
      </div>
    </div>
  )
}
