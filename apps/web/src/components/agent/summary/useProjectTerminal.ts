import { FitAddon } from '@xterm/addon-fit'
import { Terminal as XtermTerminal } from '@xterm/xterm'
import { useEffect, useRef, useState } from 'react'

import { useStableCallback } from '../../../hooks/useStableCallback'
import { useTheme } from '../../../hooks/useTheme'
import { t } from '../../../i18n'
import {
  workspaceRuntimeStreams as streams,
  claimTerminalView,
  releaseTerminalView,
} from '../../../workspace-runtime-streams'
import { xtermThemeFor } from '../../terminalTheme'

import type { WorkspaceBinding } from '../../../lib/projectWorkspace'

/** Project-only PTY over the existing authenticated runtime stream. No local shell fallback. */
export type TerminalProps = {
  teamId: string
  sessionId: string
  binding: WorkspaceBinding
  path: string
  projectRevision?: number
  actionId?: string
  repository?: string
}
export type ProjectTerminalProps = TerminalProps & {
  servers?: string[]
  openBrowser?: (url: string) => void
  terminalId?: string
  reconnect?: boolean
  shell?: string
  attach?: (text: string) => void
  active?: boolean
  tools?: HTMLElement | null
  onActivate?: () => void
  onExit?: (code: number) => void
}

export function useProjectTerminal({
  teamId,
  sessionId,
  binding,
  actionId,
  projectRevision,
  repository,
  terminalId,
  reconnect,
  shell,
  active = true,
  onExit,
}: ProjectTerminalProps) {
  const [view] = useState(() => crypto.randomUUID())
  const [attempt, retry] = useState(0)
  const [connected, connection] = useState<
    'connecting' | 'busy' | 'expired' | 'detached' | 'attached' | 'failed' | 'exited'
  >('connecting')
  const reattach = useRef(reconnect)

  useEffect(() => {
    if (reconnect) reattach.current = true
  }, [reconnect])
  const [selected, setSelected] = useState('')
  const reportExit = useStableCallback((code: number) => onExit?.(code))
  const inline = Boolean(terminalId)
  const host = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<XtermTerminal | null>(null)
  const [id] = useState(() => terminalId ?? `project-terminal-${crypto.randomUUID()}`)
  const [status, setStatus] = useState(t('Connecting to workspace terminal…'))
  const { resolved } = useTheme()
  const initialTheme = useRef(resolved)

  useEffect(() => {
    if (!host.current) return
    if (inline && !claimTerminalView(id, view)) {
      const busy = requestAnimationFrame(() => {
        setStatus(t('This terminal is open in another pane.'))
        connection('busy')
      })

      return () => cancelAnimationFrame(busy)
    }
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
    let ended = false
    let ready = false
    let rendering = !inline
    let disposed = false
    const off = streams.onLocalTerminalEvent((event) => {
      if (event.id !== id || disposed) return
      if (event.type === 'data' && rendering) terminal.write(event.data)
      if (event.type === 'connected') reattach.current = true
      if (event.type === 'expired' || event.type === 'detached' || event.type === 'busy') {
        ready = false
        if (event.type === 'detached' && !reattach.current) {
          connection('failed')

          return
        }
        connection(event.type)
        setStatus(
          event.type === 'expired'
            ? t('Session expired. Open a new shell.')
            : event.type === 'busy'
              ? t('In use in another window')
              : t('Detached'),
        )
      }
      if (event.type === 'exit') {
        ended = true
        ready = false
        connection('exited')
        reportExit(event.code)
        setStatus(
          event.code === -1
            ? t('Terminal disconnected')
            : `${t('Terminal exited')} · ${String(event.code)}`,
        )
        terminal.writeln(`\r\n${t('Terminal exited')}`)
      }
    })
    const selection = terminal.onSelectionChange(() => setSelected(terminal.getSelection()))
    const input = terminal.onData((data) => {
      if (ready) void streams.localTerminalInput(id, data).catch(() => {})
    })
    const observer = new ResizeObserver(() => {
      if (!host.current?.clientWidth || !host.current.clientHeight) return
      fit.fit()
      if (ready) void streams.localTerminalResize(id, terminal.cols, terminal.rows).catch(() => {})
    })

    observer.observe(host.current)
    const start = window.setTimeout(() => {
      connection('connecting')
      setStatus(reattach.current ? t('Reconnecting…') : t('Connecting to workspace terminal…'))

      void streams
        .localTerminalStart(id, terminal.cols, terminal.rows, {
          teamId,
          sessionId,
          projectWorkspace: true,
          persistent: inline,
          reconnect: reattach.current,
          shell,
          expectedWorkspace: binding,
          actionId,
          projectRevision,
          repository,
        })
        .then(
          () => {
            if (disposed) {
              if (!inline) void streams.localTerminalClose(id)

              return
            }
            if (ended) return
            connection('attached')
            setStatus(t('Connected'))
            if (!inline) {
              ready = true
              terminal.focus()

              return
            }
            rendering = true
            void streams.localTerminalReplay(id).then(() => {
              if (disposed) return
              terminal.write('', () => {
                if (!disposed && !ended) {
                  ready = true
                  if (host.current?.offsetWidth) terminal.focus()
                }
              })
            })
          },
          (error) => {
            if (!disposed) {
              connection((state) => (state === 'connecting' ? 'failed' : state))
              setStatus(error instanceof Error ? error.message : t('Terminal unavailable'))
            }
          },
        )
    }, 0)

    return () => {
      if (inline) releaseTerminalView(id, view)
      disposed = true
      window.clearTimeout(start)
      observer.disconnect()
      selection.dispose()
      input.dispose()
      off()
      if (!inline) void streams.localTerminalClose(id)
      terminal.dispose()
      terminalRef.current = null
    }
  }, [
    id,
    teamId,
    sessionId,
    actionId,
    projectRevision,
    repository,
    binding,
    inline,
    view,
    attempt,
    shell,
    reportExit,
  ])
  useEffect(() => {
    if (active && inline) terminalRef.current?.focus()
  }, [active, inline])
  useEffect(() => {
    if (terminalRef.current) terminalRef.current.options.theme = xtermThemeFor(resolved)
  }, [resolved])

  return {
    host,
    terminalRef,
    background: xtermThemeFor(resolved).background,
    id,
    inline,
    status,
    connected,
    selected,
    reconnect: () => {
      reattach.current = true
      retry((value) => value + 1)
    },
  }
}
