import { useQuery } from '@tanstack/react-query'
import { Loader2, Monitor } from 'lucide-react'
import { useState } from 'react'
import { api } from '../api'
import { PageMeta } from '../app/pageMeta'
import { Button } from '../components/ui/button'
import { PixelMonitor } from '../components/secondary-sidebar/PixelMonitor'
import { Row, Section } from '../components/secondary-sidebar/rows'
import { sessionDesktopsOf } from '../components/agent/panel/shells'
import { useWorkspaceTab } from '../hooks/useWorkspaceTab'
import { AppSelect } from '../components/ui/select'
import { t } from '../i18n'
import { desktopFilter, desktopScreens, parseDesktopFilter } from '../lib/desktopScreens'

import { BoxDesktopView, SessionDesktopView } from './DesktopPanes'
import { useAgentDevices } from './settings/useAgentDevices'

/** A Box's desktop with a switcher between its own and the viewer's sessions there. */
function BoxScreens({
  teamId,
  filter,
  onFilterChange,
}: {
  teamId: string
  filter: string
  onFilterChange: (filter: string) => void
}) {
  const target = parseDesktopFilter(filter)
  const deviceId = target.kind === 'box' ? target.deviceId : ''
  // Sessions open and close their displays on their own; look again now and then.
  const { list } = useAgentDevices(() => 15_000, teamId, { teamId })
  const device = list?.devices.find((each) => each.deviceId === deviceId)
  const options = desktopScreens(device, deviceId)
  const screen = target.kind === 'box' ? target.screen : undefined
  // Only a Box has screens to switch between; someone's own computer shows its one screen.
  const switcher = device?.box && (
    <AppSelect
      ariaLabel={t('Screen')}
      value={desktopFilter(deviceId, screen)}
      onValueChange={onFilterChange}
      options={options}
      className="w-48 min-w-0 max-w-full"
      triggerClassName="h-6 text-xs"
    />
  )

  // Each screen mounts its own view, so a switch connects afresh with a new link.
  return screen ? (
    <SessionDesktopView
      key={filter}
      teamId={teamId}
      display={screen.display}
      sessionId={screen.sessionId}
      switcher={switcher}
    />
  ) : (
    <BoxDesktopView
      key={filter}
      teamId={teamId}
      runtimeId={list ? (device?.desktopRuntimeId ?? null) : undefined}
      switcher={switcher}
    />
  )
}

/** `filter` is a session's X display number, or a Box's desktop (see desktopScreens). */
export function DesktopView({
  teamId,
  filter,
  onFilterChange,
}: {
  teamId: string
  filter: string
  onFilterChange: (filter: string) => void
}) {
  if (filter.startsWith('session:'))
    return (
      <ConversationDesktop
        key={filter}
        teamId={teamId}
        sessionId={filter.slice('session:'.length)}
      />
    )
  const target = parseDesktopFilter(filter)

  return target.kind === 'session' ? (
    <SessionDesktopView teamId={teamId} display={target.display} />
  ) : (
    <BoxScreens teamId={teamId} filter={filter} onFilterChange={onFilterChange} />
  )
}

/** A sidebar Computer tab starts with its conversation's actual screens, and can request one. */
export function ConversationDesktop({
  teamId,
  sessionId,
  computerName,
  onDisconnect,
}: {
  teamId: string
  sessionId: string
  computerName?: string
  onDisconnect?: () => void
}) {
  const { isActive } = useWorkspaceTab()
  const state = useQuery({
    queryKey: ['sidebar-desktop', teamId, sessionId],
    queryFn: () => api.agentGetConversation(sessionId, teamId, { messages: 'omit' }),
    enabled: isActive,
    refetchInterval: isActive ? 5000 : false,
    retry: false,
  })
  const screens = state.data
    ? sessionDesktopsOf(teamId, {
        runtimeState: state.data.runtimeState,
        foreign: state.data.isOwner !== true,
      })
    : undefined
  const [screen, setScreen] = useState<number>()
  const [opening, setOpening] = useState(false)
  const [error, setError] = useState<string>()
  const display = screen ?? screens?.desktops[0]?.display

  async function open() {
    setOpening(true)
    setError(undefined)
    try {
      const result = await api.openSessionDesktop(teamId, sessionId)

      setScreen(result.display)
      void state.refetch()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Could not open the desktop'))
    } finally {
      setOpening(false)
    }
  }

  return (
    <PageMeta pageKey="team.desktop" title={t('Computer')} icon={<Monitor className="size-3.5" />}>
      <div className="flex min-h-0 w-full min-w-0 max-w-full flex-1 flex-col [overflow-wrap:anywhere]">
        {display === undefined && computerName && (
          <div className="border-b border-line-control px-3 py-2 text-xs text-secondary">
            {computerName}
          </div>
        )}
        {display !== undefined ? (
          <SessionDesktopView
            key={display}
            teamId={teamId}
            sessionId={sessionId}
            display={display}
            computerName={computerName}
            onDisconnect={onDisconnect}
          />
        ) : (
          <div className="desktop-placeholder px-corners mx-3 mt-3 flex min-w-0 shrink-0 flex-col items-center gap-4 px-5 pt-7 pb-6 text-center">
            <PixelMonitor asleep={state.isPending || state.isError || !screens?.canOpen} />
            <div className="max-w-[260px]">
              <p className="flex items-center justify-center gap-2 text-[14px] font-semibold text-main">
                {state.isPending && <Loader2 className="size-3.5 animate-spin text-tertiary" />}
                {state.isPending ? t('Loading…') : t('No desktop is open')}
              </p>
              {state.isError || error ? (
                <p role="alert" className="mt-1 text-[12.5px] leading-[18px] text-status-danger">
                  {error ?? t('Could not load desktop information')}
                </p>
              ) : (
                screens &&
                !screens.canOpen && (
                  <p className="mt-1 text-[12.5px] leading-[18px] text-tertiary">
                    {t('The selected runtime does not offer a desktop.')}
                  </p>
                )
              )}
            </div>
            {screens?.canOpen && (
              <Button size="sm" disabled={opening} onClick={() => void open()}>
                <Monitor className="size-3.5" />
                {opening ? t('Opening…') : t('Open desktop')}
              </Button>
            )}
          </div>
        )}
        {screens && screens.desktops.length > (onDisconnect ? 1 : 0) && (
          <div className="ssr-stack shrink-0 pb-4 pt-3">
            <Section id="screens" title={t('Screens')} count={screens.desktops.length}>
              <ul>
                {screens.desktops.map((each) => (
                  <Row
                    key={each.display}
                    icon={<Monitor />}
                    title={each.title}
                    pressed={display === each.display}
                    onClick={() => setScreen(each.display)}
                  />
                ))}
              </ul>
            </Section>
          </div>
        )}
      </div>
    </PageMeta>
  )
}
