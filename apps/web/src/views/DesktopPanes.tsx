import RFB from '@novnc/novnc'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { api } from '../api'
import { parseAtlasError } from '../api/errors'
import { useWatchedDockTab } from '../app/workspace/watchedDockTabs'
import { useWorkspaceTab } from '../hooks/useWorkspaceTab'
import { t } from '../i18n'
import { connectSessionDesktop, DesktopRefusal } from '../lib/desktopConnection'
import { IpcVncChannel } from '../lib/ipcVncChannel'
import {
  desktopTabSession,
  sessionDesktopTitle,
  subscribeSessionDesktops,
} from '../lib/sessionDesktops'

import { awaitDesktopPicture } from './awaitDesktopPicture'
import { DesktopFrame } from './DesktopFrame'

import type { DesktopAttach, DesktopPhase } from '../lib/desktopConnection'
import type { DesktopControl } from '../lib/ipcVncChannel'

/** Keep a hidden Computer tab's VNC stream briefly so quick tab switches stay instant, then suspend it. */
const HIDDEN_STREAM_GRACE_MS = 8_000

type ControlState = DesktopControl | 'pending'

function controlStatus(state: ControlState) {
  switch (state) {
    case 'human':
      return t('You control this desktop.')
    case 'pending':
      return t('Waiting for the Computer…')
    case 'busy':
      return t('Another window or Task controls this desktop.')
    case 'unsupported':
      return t('Check screen permissions and the stop shortcut on this Computer, then reconnect.')
    case 'agent':
      return t('Watching the runtime’s desktop.')
  }
}

/**
 * Enter view-only. Human control pauses the agent's input tools.
 * A Box reconnects as a viewer. A personal screen (display 0) waits for
 * an explicit retry after a stop or denial.
 */
export function SessionDesktopView({
  teamId,
  display,
  sessionId,
  computerName,
  onDisconnect,
  compact,
  switcher,
}: {
  teamId: string
  display: number
  /** Another of the viewer's conversations on the Box; else the one whose tab this is. */
  sessionId?: string
  computerName?: string
  onDisconnect?: () => void
  compact?: boolean
  switcher?: React.ReactNode
}) {
  const { tabId: dockId, isActive } = useWorkspaceTab()
  const watched = useWatchedDockTab(dockId)
  const [previewId] = useState(() => crypto.randomUUID())
  const tabId = compact ? previewId : dockId
  const streamWanted = Boolean(compact || isActive || watched)
  const [streamActive, setStreamActive] = useState(streamWanted)
  const live = display === 0 ? streamWanted : streamActive

  if (streamWanted && !streamActive) setStreamActive(true)

  useEffect(() => {
    if (streamWanted || !streamActive) return
    const timer = window.setTimeout(() => setStreamActive(false), HIDDEN_STREAM_GRACE_MS)

    return () => window.clearTimeout(timer)
  }, [streamWanted, streamActive])

  // From the tab, not the chat on screen: a dock keeps other sessions' desktop tabs mounted.
  const conversationId = sessionId ?? desktopTabSession(tabId)
  const host = useRef<HTMLDivElement>(null)
  const rfbRef = useRef<RFB | null>(null)
  const channelRef = useRef<IpcVncChannel | null>(null)
  const retryRef = useRef<(() => void) | null>(null)
  const [phase, setPhase] = useState<DesktopPhase>({ kind: 'connecting' })
  const [control, setControl] = useState<ControlState>('agent')
  const title = useSyncExternalStore(subscribeSessionDesktops, () =>
    conversationId ? sessionDesktopTitle(conversationId, display) : undefined,
  )

  useEffect(() => {
    const target = host.current

    if (!live || !target || !conversationId || !tabId) return
    setPhase({ kind: 'connecting' })
    // The main process signs each stream with the current token; nothing is held here.
    const attach: DesktopAttach<null> = (_link, { opened, closed }) => {
      const channel = new IpcVncChannel(tabId).open({ teamId, sessionId: conversationId, display })
      const rfb = new RFB(target, channel as unknown as WebSocket, { shared: true })

      rfb.viewOnly = true
      rfb.scaleViewport = true
      rfb.background = 'transparent'
      // Some WebKit mouse-down events name the pressed button but report an
      // empty bitmask. noVNC reads only the mask and would send a second release.
      const normalizePress = (event: MouseEvent) => {
        if (rfb.viewOnly || event.buttons || !(event.target instanceof HTMLCanvasElement)) return
        const mask = [1, 4, 2][event.button]

        if (mask && Object.isExtensible(event))
          Object.defineProperty(event, 'buttons', { value: mask })
      }

      target.addEventListener('mousedown', normalizePress, true)
      // Connected once the desktop shows: a stream that never draws counts as a failed
      // attempt, so the tab says so instead of staying blank.
      let stopWaiting: (() => void) | undefined

      const disconnected = () => {
        // Before the upgrade a just-published display may still be absent.
        // After it, retrying could repeat an OS prompt or undo a local stop.
        if (display === 0 && channel.accepted)
          closed(new DesktopRefusal('closed', t('Disconnected')))
        else closed()
      }

      rfb.addEventListener('connect', () => {
        stopWaiting = awaitDesktopPicture(target, channel, opened, disconnected)
      })
      rfb.addEventListener('disconnect', disconnected)
      rfbRef.current = rfb
      channelRef.current = channel
      setControl('agent')
      channel.oncontrol = (owner) => {
        if (channelRef.current !== channel) return
        rfb.viewOnly = owner !== 'human'
        setControl(owner)
      }

      return () => {
        stopWaiting?.()
        target.removeEventListener('mousedown', normalizePress, true)
        rfb.removeEventListener('disconnect', disconnected)
        channel.oncontrol = undefined
        channel.onframe = undefined
        rfb.disconnect()
        channel.close()
        if (rfbRef.current === rfb) rfbRef.current = null
        if (channelRef.current === channel) channelRef.current = null
      }
    }
    const connection = connectSessionDesktop({
      display,
      reopen: () => api.openSessionDesktop(teamId, conversationId),
      attach,
      onPhase: setPhase,
    })

    retryRef.current = connection.restart

    return () => {
      retryRef.current = null
      connection.stop()
    }
  }, [live, conversationId, tabId, teamId, display])

  const toggle = () => {
    const channel = channelRef.current

    if (!channel || control === 'pending' || control === 'unsupported') return
    if (rfbRef.current) rfbRef.current.viewOnly = true
    setControl('pending')
    channel.control(control === 'human' ? 'agent' : 'human')
  }

  if (compact)
    return (
      <div className="relative h-full w-full">
        <div ref={host} className="absolute inset-0 flex min-w-0 overflow-hidden" />
        {phase.kind !== 'connected' ? (
          <div className="absolute inset-0 grid place-content-center gap-2 bg-surface-sunken p-4 text-center text-xs text-secondary">
            {phase.kind === 'stopped' ? phase.message : t('Connecting to the desktop…')}
            {phase.kind === 'stopped' && (
              <button type="button" onClick={() => retryRef.current?.()}>
                {t('Retry')}
              </button>
            )}
          </div>
        ) : (
          control !== 'unsupported' && (
            <button
              type="button"
              disabled={control === 'pending'}
              onClick={toggle}
              className="absolute bottom-2 right-2 rounded-lg border border-line-control bg-surface-raised px-2 py-1 text-xs text-main shadow-sm hover:bg-state-hover"
            >
              {control === 'human' ? t('Hand back') : t('Take over')}
            </button>
          )
        )}
      </div>
    )

  return (
    <DesktopFrame
      title={title ?? computerName ?? t('Desktop :{display}', { display: String(display) })}
      phase={conversationId ? phase : { kind: 'connecting' }}
      status={
        !conversationId
          ? t('Select a runtime to see its desktop.')
          : phase.kind === 'connected'
            ? controlStatus(control)
            : undefined
      }
      action={
        <>
          {control !== 'unsupported' && (
            <button
              type="button"
              onClick={toggle}
              disabled={control === 'pending'}
              className="desktop-button px-corners px-3 py-1 font-medium text-main disabled:opacity-60"
            >
              {control === 'human' ? t('Hand back') : t('Take over')}
            </button>
          )}
          {onDisconnect && (
            <button
              className="rounded-md px-2 py-1 text-secondary hover:bg-state-hover hover:text-main"
              type="button"
              onClick={onDisconnect}
            >
              {t('Disconnect')}
            </button>
          )}
        </>
      }
      switcher={switcher}
      onRetry={() => retryRef.current?.()}
      host={host}
    />
  )
}

/**
 * A Box's own desktop, for its owner: its host opens one on request, as any of their
 * computers does (runtime-desktop.ts), and it is watched like a conversation's. Without
 * the host's runtime id there is nothing to open: the Box is away, or it is not theirs.
 */
export function BoxDesktopView({
  teamId,
  runtimeId,
  switcher,
}: {
  teamId: string
  /** Undefined until the device list has loaded; null when it offers none. */
  runtimeId: string | null | undefined
  switcher?: React.ReactNode
}) {
  const host = useRef<HTMLDivElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [opened, setOpened] = useState<{ key: string; display?: number; error?: string }>()
  const sessionId = runtimeId ? `runtime/${runtimeId}` : undefined
  const key = `${sessionId ?? ''}#${String(attempt)}`
  const current = opened?.key === key ? opened : undefined

  useEffect(() => {
    if (!sessionId) return
    api.openSessionDesktop(teamId, sessionId).then(
      ({ display }) => setOpened({ key, display }),
      (error: unknown) => setOpened({ key, error: parseAtlasError(error).message }),
    )
  }, [teamId, sessionId, key])

  if (sessionId && current?.display !== undefined)
    return (
      <SessionDesktopView
        teamId={teamId}
        display={current.display}
        sessionId={sessionId}
        switcher={switcher}
      />
    )
  const message = runtimeId === null ? t('Computer is offline.') : current?.error

  return (
    <DesktopFrame
      title={t('Desktop')}
      phase={message ? { kind: 'stopped', reason: 'offline', message } : { kind: 'connecting' }}
      switcher={switcher}
      onRetry={() => setAttempt((n) => n + 1)}
      host={host}
    />
  )
}
