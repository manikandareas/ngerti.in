import { Terminal as XtermTerminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { useEffect, useRef, useState } from 'react'
import { useTheme } from '../../../hooks/useTheme'
import { t } from '../../../i18n'
import { workspaceRuntimeStreams as streams } from '../../../workspace-runtime-streams'
import type { WorkspaceBinding } from '../../../lib/projectWorkspace'
import { Modal } from '../../Modal'
import { xtermThemeFor } from '../../terminalTheme'

/** Project-only PTY over the existing authenticated runtime stream. No local shell fallback. */
export function ProjectTerminalDialog({
  teamId,
  sessionId,
  binding,
  path,
  actionId,
  repository,
  onClose,
}: {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  path: string
  actionId?: string
  repository?: string
  onClose: () => void
}) {
  const host = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<XtermTerminal | null>(null)
  const [id] = useState(() => 'project-terminal-' + crypto.randomUUID())
  const [status, setStatus] = useState(t('Connecting to workspace terminal…'))
  const { resolved } = useTheme()
  const initialTheme = useRef(resolved)
  useEffect(() => {
    if (!host.current) return
    const terminal = new XtermTerminal({
      cursorBlink: true,
      fontSize: 12,
      scrollback: 3000,
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      theme: xtermThemeFor(initialTheme.current),
    })
    terminalRef.current = terminal
    const fit = new FitAddon()
    terminal.loadAddon(fit)
    terminal.open(host.current)
    fit.fit()
    let ready = false
    let disposed = false
    const off = streams.onLocalTerminalEvent((event) => {
      if (event.id !== id || disposed) return
      if (event.type === 'data') terminal.write(event.data)
      if (event.type === 'exit') {
        ready = false
        setStatus(t('Terminal exited'))
        terminal.writeln('\r\n' + t('Terminal exited'))
      }
    })
    const input = terminal.onData((data) => {
      if (ready) void streams.localTerminalInput(id, data).catch(() => {})
    })
    const observer = new ResizeObserver(() => {
      fit.fit()
      if (ready) void streams.localTerminalResize(id, terminal.cols, terminal.rows).catch(() => {})
    })
    observer.observe(host.current)
    const start = window.setTimeout(() => {
      void streams
        .localTerminalStart(id, terminal.cols, terminal.rows, {
          teamId,
          sessionId,
          projectWorkspace: true,
          expectedWorkspace: binding,
          actionId,
          repository,
        })
        .then(
          () => {
            if (disposed) {
              void streams.localTerminalClose(id)
              return
            }
            ready = true
            setStatus(t('Connected'))
            terminal.focus()
          },
          (error) => {
            if (!disposed)
              setStatus(error instanceof Error ? error.message : t('Terminal unavailable'))
          },
        )
    }, 0)
    return () => {
      disposed = true
      window.clearTimeout(start)
      observer.disconnect()
      input.dispose()
      off()
      void streams.localTerminalClose(id)
      terminal.dispose()
      terminalRef.current = null
    }
  }, [id, teamId, sessionId, actionId, repository, binding])
  useEffect(() => {
    if (terminalRef.current) terminalRef.current.options.theme = xtermThemeFor(resolved)
  }, [resolved])
  return (
    <Modal
      open
      onClose={onClose}
      closeOnBackdrop={false}
      title={t('Workspace terminal')}
      width={960}
      focusFirstControl={false}
    >
      <div className="grid gap-2 p-4">
        <p title={path} className="truncate text-xs text-secondary">
          {path}
        </p>
        <p role="status" className="text-xs text-secondary">
          {status}
        </p>
        <div
          ref={host}
          className="h-[60vh] overflow-hidden rounded-lg border border-line-control bg-surface p-2"
        />
        <p className="text-xs text-tertiary">
          {t(
            'Closing this terminal stops its process. It is connected to the selected task computer.',
          )}
        </p>
      </div>
    </Modal>
  )
}
