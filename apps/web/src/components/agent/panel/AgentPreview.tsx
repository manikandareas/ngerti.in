import { lazy, Suspense, useEffect, useState } from 'react'

import { t } from '../../../i18n'
import { useAgentRuntimeStates } from '../../../lib/agentRuntimeStates'
import { runtimeTypingIn } from '../../../lib/runtimeExecution'
import { request, withQuery } from '../../../workspace-request'
import { useAgentSessions } from '../../sidebar/agentSessions'

import { PreviewSurface } from './PreviewSurface'
import { desktopsFromRuntimeState } from './shells'
import { DESKTOP_TOOL } from './useSessionDesktops'

import type { Tab } from './model'
import type { MessageAgent } from '../AgentMessageRow'

const Desktop = lazy(async () => ({
  default: (await import('../../../views/DesktopPanes')).SessionDesktopView,
}))

const LiveBrowser = lazy(() => import('../../code/browser/LiveBrowser'))

type Frame = {
  tab?: number
  tabs?: number[]
  image?: string
  host?: string
  kind: 'browser' | 'cua'
}

function activity(tab: Tab) {
  for (let i = tab.messages.length - 1; i >= 0; i--) {
    const message = tab.messages[i]

    if (message.role === 'user') break
    for (let j = message.parts.length - 1; j >= 0; j--) {
      const part = message.parts[j]

      if (part.type !== 'tool') continue
      if (DESKTOP_TOOL.test(part.toolName)) return 'desktop'
      if (/(?:^|__|[./])local_cua$/.test(part.toolName)) return 'cua'
      if (/(?:^|__|[./])local_browser$/.test(part.toolName)) {
        const action = (part.input as { action?: string } | undefined)?.action

        if (action === 'tabs') continue
        if (action === 'fill') return

        return 'browser'
      }
    }
  }
}

export function AgentPreview(props: { tab: Tab; teamId: string; floating: boolean; room: number }) {
  const { tab, teamId, floating, room } = props
  const kind = activity(tab)

  if (!kind) return null
  const display = desktopsFromRuntimeState(tab.runtimeState).find(
    (d) => kind === 'desktop' || (kind === 'cua' && d.display === 0),
  )?.display

  return (
    <Preview
      key={JSON.stringify([teamId, tab.sessionId, tab.streamId, kind])}
      teamId={teamId}
      agent={{ sessionId: tab.sessionId, provider: tab.agentRuntime }}
      task
      streamId={tab.streamId}
      streaming={tab.streaming}
      expected={kind}
      display={display}
      floating={floating}
      room={room}
    />
  )
}

export function BotPreview({
  teamId,
  botId,
  channelId,
}: {
  teamId: string
  botId: string
  channelId: string
}) {
  const bot = useAgentSessions(teamId).data?.find((row) => row.sessionId === botId)
  const state = useAgentRuntimeStates().get(botId)
  const streamId = bot?.activeRun?.streamId

  if (!bot?.isOwner || !streamId || !runtimeTypingIn(state, channelId)) return null
  const display = desktopsFromRuntimeState(state).find((d) => d.display !== 0)?.display

  return (
    <Preview
      key={streamId}
      teamId={teamId}
      agent={{
        sessionId: botId,
        avatar: bot.avatar,
        avatarBackground: bot.avatarBackground,
        provider: bot.agentRuntime,
      }}
      streamId={streamId}
      streaming
      expected="auto"
      display={display}
    />
  )
}

function usePreviewFrame(
  teamId: string,
  sessionId: string,
  streamId: string | null,
  expected?: string,
) {
  const [frame, setFrame] = useState<Frame>()

  useEffect(() => {
    if (!streamId) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    const path = withQuery(
      `/teams/${encodeURIComponent(teamId)}/browser-tabs/${encodeURIComponent(sessionId)}/preview`,
      { stream: streamId },
    )

    let failures = 0

    async function refresh() {
      let delay = 1000

      try {
        const result = await request<{ frame: Frame | null }>(
          path,
          'GET',
          undefined,
          6000,
          controller.signal,
        )

        if (controller.signal.aborted) return
        failures = 0
        const next = result.frame

        setFrame((old) => {
          if (!next || (expected !== 'auto' && next.kind !== expected)) return undefined
          if (next.tab && old?.tab === next.tab && String(old.tabs) === String(next.tabs))
            return old

          return next
        })
        if (next?.kind === 'browser') delay = next.tab ? 1800 : 500
      } catch (error) {
        if (controller.signal.aborted) return
        const code = (error as { code?: string })?.code

        if (++failures >= 2 || (code && ['unauthorized', 'forbidden', 'not_found'].includes(code)))
          setFrame(undefined)
        delay = 2500
      }
      timer = setTimeout(() => void refresh(), delay)
    }
    void refresh()

    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [teamId, sessionId, streamId, expected])

  return frame
}

function Preview({
  teamId,
  agent,
  task = false,
  streamId,
  streaming,
  expected,
  display: held,
  floating = false,
  room = 0,
}: {
  teamId: string
  agent: MessageAgent
  task?: boolean
  streamId: string | null
  streaming: boolean
  expected?: 'auto' | 'browser' | 'desktop' | 'cua'
  display?: number
  floating?: boolean
  room?: number
}) {
  const { sessionId } = agent
  const [closed, close] = useState(false)
  const [visible, show] = useState(() => typeof document !== 'undefined' && !document.hidden)

  useEffect(() => {
    const change = () => {
      show(!document.hidden)
    }

    document.addEventListener('visibilitychange', change)

    return () => document.removeEventListener('visibilitychange', change)
  }, [])
  const watching = streaming && visible && !closed && (expected === 'auto' || held === undefined)
  const frame = usePreviewFrame(teamId, sessionId, watching ? streamId : null, expected)
  const kind =
    expected === 'auto' ? (frame?.kind ?? (held !== undefined ? 'desktop' : undefined)) : expected
  const display = kind === 'desktop' || (kind === 'cua' && held === 0) ? held : undefined
  const desktop = display !== undefined && streaming
  const ready = desktop || (frame && frame.kind === kind)

  if (closed || (!visible && !frame?.tab) || !ready || ((floating || frame?.tab) && !streaming))
    return null

  const title = kind === 'browser' ? (frame?.host ?? t('Browser')) : t('Computer Use')

  return (
    <PreviewSurface
      agent={agent}
      task={task}
      title={title}
      browser={kind === 'browser'}
      floating={floating}
      room={room}
      onClose={() => close(true)}
    >
      {frame?.tab && streamId && !desktop ? (
        (compact: boolean, header: HTMLDivElement | null) => (
          <Suspense fallback={null}>
            <LiveBrowser
              teamId={teamId}
              sessionId={sessionId}
              streamId={streamId}
              active={frame.tab!}
              tabs={frame.tabs ?? []}
              header={header}
              compact={compact}
            />
          </Suspense>
        )
      ) : desktop ? (
        <Suspense fallback={null}>
          <Desktop compact teamId={teamId} sessionId={sessionId} display={display} />
        </Suspense>
      ) : (
        <img src={frame?.image} alt={title} className="m-0 h-full w-full object-contain" />
      )}
    </PreviewSurface>
  )
}
