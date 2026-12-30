import { selectCheckoutRepository } from '@/lib/agent/projects/repositories'
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { validateTaskWorkspace, assertExpectedWorkspace } from '@/lib/agent/projects/task-binding'
import {
  attachTerminalReader,
  detachTerminalReader,
  recordProjectTerminal,
  finishProjectTerminal,
  markTerminalExitUnknown,
} from '@/lib/agent/projects/terminal-store'
import { logError } from '@/lib/observability'
import { AppError } from '@/lib/errors'
import { OpenAbAcpClient } from './openab-acp-client'
import type { WSEvents, WSContext } from 'hono/ws'

import { runtimeTerminalTarget, verifyTerminalAction, watchTerminalAccess } from './terminal-access'
import { terminalEvents } from './terminal-events'

// Admission is synchronous per backend process; the runtime enforces its global PTY cap.
const activeTerminals = new Map<string, number>()

function dimension(value: string | undefined, fallback: number) {
  const number = Number(value)

  return Number.isInteger(number) ? Math.max(2, Math.min(500, number)) : fallback
}

/** A Project PTY lives on its Computer. Each stream holds a temporary input lease. */
export function runtimeTerminalEvents(
  target: Awaited<ReturnType<typeof runtimeTerminalTarget>>,
  size: { cols?: string; rows?: string } = {},
): WSEvents {
  let client: OpenAbAcpClient | undefined
  let stopped = false
  let ready = false
  let admitted = false
  const terminalId = target.terminalId ?? randomUUID()
  const reader = randomUUID()
  let attached = false
  let terminating = false
  let authorizing: ReturnType<typeof setInterval> | undefined
  let recorded = false
  let startSent = false
  let exitConfirmed = false
  let onExit = () => {}
  const exited = new Promise<void>((resolve) => {
    onExit = resolve
  })
  const close = () => {
    if (stopped) return
    clearInterval(authorizing)
    stopped = true
    if (admitted) {
      admitted = false
      const count = (activeTerminals.get(target.userId) ?? 1) - 1

      if (count) activeTerminals.set(target.userId, count)
      else activeTerminals.delete(target.userId)
    }
    void (async () => {
      if (
        target.binding &&
        !terminating &&
        !exitConfirmed &&
        startSent &&
        (!target.actionCommand || ready)
      ) {
        if (attached && client)
          await Promise.race([client.terminalRequest('detach', { terminalId }), sleep(2000)]).catch(
            () => {},
          )
        client?.close()
        if (recorded) await detachTerminalReader(terminalId, reader)

        return
      }
      if (recorded && startSent && !exitConfirmed && client) {
        try {
          await Promise.race([client.terminalRequest('close', { terminalId }), sleep(3_000)])
          await Promise.race([exited, sleep(3_000)])
        } catch {
          /* Lost contact cannot confirm process exit. */
        }
      }
      client?.close()
      if (recorded) {
        if (!startSent || exitConfirmed) await finishProjectTerminal(terminalId)
        else await markTerminalExitUnknown(terminalId)
      }
    })().catch((error) =>
      logError('agent.project_terminal.close_failed', error, { session_id: target.sessionId }),
    )
  }

  async function start(ws: WSContext) {
    try {
      const count = activeTerminals.get(target.userId) ?? 0

      if (count >= 8) throw new Error('Close a runtime terminal before opening another one.')
      activeTerminals.set(target.userId, count + 1)
      admitted = true
      client = await OpenAbAcpClient.connect(target.endpoint)
      if (stopped) {
        client.close()

        return
      }
      client.onClosed(() => {
        close()
        ws.close()
      })
      const initialized = await client.initialize()
      const capabilities = initialized.agentCapabilities as
        { _meta?: Record<string, unknown> } | undefined

      if (capabilities?._meta?.['dev.openab/runtimeTerminal'] !== true)
        throw new Error(
          'This runtime does not offer interactive terminals. Update it and enable terminal support.',
        )
      const windows =
        target.platform === 'win32' ||
        target.platform === 'windows' ||
        /^[a-z]:[\\/]/i.test(target.cwd ?? '')
      if (windows && capabilities._meta['dev.openab/runtimeTerminalBackend'] !== 'conpty-v1')
        throw new Error(
          'Update the Windows Computer and install Git for Windows to open a ConPTY terminal.',
        )
      if (windows && !['sh', 'bash'].includes(target.shell))
        throw new Error('Choose sh or bash on this Windows Computer.')
      if (target.cwd && capabilities?._meta?.['dev.openab/runtimeTerminalCwd'] !== true)
        throw new Error(
          'This runtime does not offer project terminal working directories. Update the runtime.',
        )
      if (target.binding && capabilities?._meta?.['dev.openab/runtimeTerminalSessions'] !== true)
        throw new Error(
          'This runtime does not offer reconnectable terminals. Update the Computer to start one.',
        )
      if (stopped) return
      client.onTerminalFrame = (frame) => {
        if ((frame as { type?: string } | null)?.type === 'exit') {
          if (target.binding)
            void finishProjectTerminal(terminalId).catch((error) =>
              logError('agent.project_terminal.exit_failed', error),
            )
          exitConfirmed = true
          onExit()
        }
        if (stopped) return
        try {
          ws.send(JSON.stringify(frame))
        } catch {
          close()
          ws.close()

          return
        }
        if ((frame as { type?: string } | null)?.type === 'exit') {
          close()
          ws.close()
        }
      }
      if (target.checkout) {
        if (!target.attach)
          await recordProjectTerminal(
            { teamId: target.teamId, ownerId: target.userId },
            target.checkout,
            terminalId,
            target.binding
              ? { binding: target.binding, reader, shell: target.shell, actionId: target.actionId }
              : undefined,
          )
        recorded = !target.attach
        const current = await validateTaskWorkspace(
          { teamId: target.teamId, ownerId: target.userId },
          target.sessionId,
          target.runtimeId,
        )

        if (!current)
          throw new AppError(409, 'project_workspace_changed', 'The task workspace changed.')
        assertExpectedWorkspace(current, target.workspace)
        assertExpectedWorkspace(
          target.repository ? selectCheckoutRepository(current, target.repository) : current,
          target.checkout,
        )
        if (stopped) {
          if (recorded) await finishProjectTerminal(terminalId)

          return
        }
      }
      startSent = true
      const result = (await client.terminalRequest(target.attach ? 'attach' : 'start', {
        ...(target.binding ? { binding: target.binding, after: target.after ?? 0 } : {}),
        terminalId,
        sessionId: target.sessionId,
        shell: target.shell,
        cols: dimension(size.cols, 80),
        rows: dimension(size.rows, 24),
        ...(target.cwd ? { cwd: target.cwd } : {}),
      })) as { busy?: boolean; expired?: boolean; started?: boolean }

      if (stopped) return
      if (target.binding) {
        if (result?.expired) {
          await finishProjectTerminal(terminalId)
          ws.send(JSON.stringify({ type: 'expired' }))
          close()
          ws.close()

          return
        }
        if (result?.busy || !result?.started) {
          ws.send(JSON.stringify({ type: 'busy' }))
          close()
          ws.close()

          return
        }
        recorded = true
        attached = true
        await attachTerminalReader(terminalId, reader)
        if (stopped) {
          await detachTerminalReader(terminalId, reader)

          return
        }
      }
      // Verify the exact action again before releasing this terminal for input.
      if (target.actionCommand && !target.attach) {
        await verifyTerminalAction(target)
        if (stopped) return
      }
      ready = true
      ws.send(
        JSON.stringify({
          type: 'ready',
          runtimeId: target.runtimeId,
          label: target.label,
          terminalId,
          attached: !!target.attach,
          shell: target.shell,
        }),
      )
      // A grant can be revoked while a shell is visible. Drop the input
      // lease even when this tab stays open through the permission change.
      if (target.binding) {
        authorizing = watchTerminalAccess(
          target,
          () => stopped,
          () => {
            close()
            ws.close(4003, 'Terminal access changed')
          },
        )
      }
      if (target.actionCommand && !target.attach && !stopped)
        await client.terminalRequest('input', { terminalId, data: target.actionCommand })
    } catch (error) {
      if (!stopped)
        ws.send(
          JSON.stringify({
            type: 'error',
            message:
              error instanceof Error &&
              (error.message.startsWith('This runtime does not offer') ||
                error.message.startsWith('Close a runtime terminal'))
                ? error.message
                : 'Could not connect to the runtime terminal.',
          }),
        )
      close()
      ws.close()
    }
  }

  return terminalEvents({
    start,
    close,
    terminalId,
    managed: !!target.binding,
    isStopped: () => stopped,
    isReady: () => ready,
    getClient: () => client,
    onTerminate: () => {
      terminating = true
      ready = false
    },
  })
}

export { runtimeTerminalTarget } from './terminal-access'
