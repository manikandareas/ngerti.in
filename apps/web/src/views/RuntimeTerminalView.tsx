import { useQuery } from '@tanstack/react-query'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal as XtermTerminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { Eraser, Loader2, SquareTerminal } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { api } from '../api'
import { PageMeta } from '../app/pageMeta'
import { Empty, iconButton } from '../components/secondary-sidebar/rows'
import { Button } from '../components/ui/button'
import { xtermThemeFor } from '../components/terminalTheme'
import { useTheme } from '../hooks/useTheme'
import { useWorkspaceTab } from '../hooks/useWorkspaceTab'
import { t } from '../i18n'
import { workspaceBindingKey } from '../api/workspace-binding'
import type { WorkspaceBinding } from '../api/workspace-binding'

/** The existing terminal API only admits a prepared project workspace. */
export function RuntimeTerminalView({ teamId, sessionId }: { teamId: string; sessionId?: string }) {
  const { conversationId, isActive } = useWorkspaceTab()
  const target = sessionId || conversationId
  const query = useQuery({
    queryKey: ['sidebar-terminal-binding', teamId, target],
    queryFn: () => api.agentGetConversation(target!, teamId, { messages: 'omit' }),
    enabled: Boolean(target && isActive),
    retry: false,
  })
  const workspace = query.data?.workspace
  const binding =
    query.data?.isOwner === true &&
    workspace?.computer &&
    (!workspace.state || workspace.state === 'ready')
      ? { computer: workspace.computer, path: workspace.path, workspaceId: workspace.workspaceId }
      : undefined

  return (
    <PageMeta
      pageKey="team.terminal"
      title={t('Terminal')}
      icon={<SquareTerminal className="size-3.5" />}
    >
      {target && binding ? (
        <ProjectTerminalPane
          key={workspaceBindingKey(binding)}
          teamId={teamId}
          target={target}
          binding={binding}
        />
      ) : (
        <Empty
          icon={
            target && query.isPending ? <Loader2 className="animate-spin" /> : <SquareTerminal />
          }
          title={target && query.isPending ? t('Loading workspace…') : t('Workspace terminal')}
          note={
            query.isError
              ? t('Could not load this task’s workspace.')
              : t('A terminal is available in a prepared project workspace that you own.')
          }
        >
          {query.isError && (
            <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
              {t('Retry')}
            </Button>
          )}
        </Empty>
      )}
    </PageMeta>
  )
}

function ProjectTerminalPane({
  teamId,
  target,
  binding,
}: {
  teamId: string
  target: string
  binding: WorkspaceBinding
}) {
  const { tabId, isActive } = useWorkspaceTab()
  // Keep the authorized binding stable for the lifetime of this tab attachment.
  const expected = useRef(binding).current
  const { resolved } = useTheme()
  const initialTheme = useRef(resolved)
  const host = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<XtermTerminal | null>(null)
  const [status, setStatus] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  const [activated, setActivated] = useState(isActive)

  if (isActive && !activated) setActivated(true)

  useEffect(() => {
    const element = host.current

    if (!element || !target || !tabId || !activated) return
    let disposed = false
    let ready = false
    let off: (() => void) | undefined
    const terminal = new XtermTerminal({
      cursorBlink: true,
      fontSize: 12,
      lineHeight: 1.2,
      scrollback: 5000,
      theme: xtermThemeFor(initialTheme.current),
    })

    terminalRef.current = terminal
    const fit = new FitAddon()

    terminal.loadAddon(fit)
    terminal.open(element)
    if (element.clientWidth && element.clientHeight) fit.fit()
    setFailed(false)
    setStatus(t('Connecting to workspace terminal…'))
    const input = terminal.onData((data) => {
      if (ready)
        void api.localTerminalInput(tabId, data).catch(() => setStatus(t('Terminal unavailable')))
    })
    const resize = new ResizeObserver(() => {
      if (!element.clientWidth || !element.clientHeight) return
      fit.fit()
      if (ready) void api.localTerminalResize(tabId, terminal.cols, terminal.rows).catch(() => {})
    })

    resize.observe(element)
    const timer = window.setTimeout(() => {
      void api
        .localTerminalStart(tabId, terminal.cols, terminal.rows, {
          teamId,
          sessionId: target,
          projectWorkspace: true,
          expectedWorkspace: expected,
        })
        .then(
          ({ shell }) => {
            if (disposed) return
            setStatus(shell)
            off = api.onLocalTerminalEvent((event) => {
              if (event.id !== tabId || disposed) return
              if (event.type === 'data') terminal.write(event.data)
              if (event.type === 'replayed') {
                if (event.resumed)
                  terminal.write('', () => {
                    ready = true
                  })
                else ready = true
              }
              if (event.type === 'exit') {
                ready = false
                setFailed(true)
                setStatus(t('Terminal exited'))
                terminal.writeln(`\r\n[exit ${event.code}]`)
              }
            })
            void api.localTerminalReplay(tabId).catch(() => {
              if (!disposed) setStatus(t('Could not replay terminal output'))
            })
          },
          (error: unknown) => {
            if (!disposed) {
              setFailed(true)
              setStatus(error instanceof Error ? error.message : t('Terminal unavailable'))
            }
          },
        )
    }, 0)

    return () => {
      disposed = true
      window.clearTimeout(timer)
      resize.disconnect()
      input.dispose()
      off?.()
      terminal.dispose()
      terminalRef.current = null
    }
    // A hidden tab stays attached; resizing waits for it to become visible again.
  }, [tabId, teamId, target, expected, attempt, activated])
  useEffect(() => {
    if (terminalRef.current) terminalRef.current.options.theme = xtermThemeFor(resolved)
  }, [resolved])

  return (
    <div className="flex min-h-0 flex-1 flex-col p-3">
      <div className="mb-2 flex shrink-0 items-center gap-2">
        <span
          role="status"
          className="min-w-0 flex-1 truncate text-[12px] text-tertiary"
          title={status}
        >
          {status || expected.path}
        </span>
        {failed && (
          <button
            type="button"
            className="text-xs text-secondary hover:text-main"
            onClick={() => setAttempt((value) => value + 1)}
          >
            {t('Reconnect')}
          </button>
        )}
        <button
          type="button"
          aria-label={t('Clear terminal')}
          onClick={() => terminalRef.current?.clear()}
          className={iconButton}
        >
          <Eraser className="size-3.5" />
        </button>
      </div>
      <div ref={host} className="min-h-0 flex-1 overflow-hidden rounded-2xl bg-surface p-2" />
    </div>
  )
}
