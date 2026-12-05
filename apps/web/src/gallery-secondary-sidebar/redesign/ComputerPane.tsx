// Redesign: the sidebar's Computer tab. A gallery stand-in: the production view streams the
// screen over VNC, which a plain browser page cannot reach.
import { clsx } from 'clsx'
import { AppWindow, Check, Hand, Maximize2, Monitor, MousePointer2 } from 'lucide-react'
import { useEffect, useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { Tooltip } from '../../components/ui/tooltip'
import { useAgentAvatarBackground } from '../../lib/agentAvatarChoices'
import { TEAM } from '../fixtures'

import { Row, Section } from './sections'

const line = 'h-1.5 rounded-full bg-[rgba(var(--color-text-base),0.1)]'

function useClock() {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15_000)

    return () => window.clearInterval(timer)
  }, [])

  return now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/** A tint token as a soft fill; None falls back to slate. */
function tinted(background: string | null | undefined, alpha: number) {
  return `rgba(var(--color-avatar-${!background || background === 'none' ? 'slate' : background}), ${String(alpha)})`
}

/** The screen, drawn small: two windows at work and the Bot's own cursor among them. */
function Screen({
  bot,
  name,
  avatar,
  background,
  wallpaper,
  control,
  onControl,
}: {
  bot: string
  name: string
  avatar: string | undefined
  background: string | null | undefined
  wallpaper: string
  control: boolean
  onControl: (control: boolean) => void
}) {
  const clock = useClock()

  return (
    <div
      className={clsx(
        'group relative aspect-[16/10] w-full overflow-hidden rounded-2xl transition-shadow',
        control ? 'ring-2 ring-line-focus' : 'ring-1 ring-line-control',
      )}
      style={{ background: wallpaper }}
    >
      <div className="flex h-[8%] items-center justify-between bg-surface-sheet/70 px-2.5 text-[9px] text-secondary">
        <span className="font-medium">Activities</span>
        <span className="tabular-nums">{clock}</span>
      </div>
      <div className="absolute top-[15%] left-[5%] h-[56%] w-[60%] overflow-hidden rounded-lg bg-surface-sheet shadow-md">
        <div className="flex h-[13%] items-center gap-1 px-2">
          {[0, 1, 2].map((dot) => (
            <span key={dot} className="size-1.5 rounded-full bg-line-control" />
          ))}
          <span className="ml-1.5 h-[45%] flex-1 rounded-full bg-[rgba(var(--color-text-base),0.06)]" />
        </div>
        <div className="flex flex-col gap-1.5 p-2.5">
          <span className={clsx(line, 'h-2 w-1/2 bg-[rgba(var(--color-text-base),0.25)]')} />
          <span className={clsx(line, 'w-5/6')} />
          <span className={clsx(line, 'w-2/3')} />
          <div className="mt-1 grid grid-cols-3 gap-1">
            {['lilac', 'peach', 'mint'].map((tint) => (
              <span key={tint} className="h-6 rounded" style={{ background: tinted(tint, 0.6) }} />
            ))}
          </div>
        </div>
      </div>
      <div className="absolute right-[5%] bottom-[9%] h-[40%] w-[44%] overflow-hidden rounded-lg bg-surface-sheet p-2 font-mono text-[7.5px] leading-[1.6] text-tertiary shadow-md">
        <p>$ pnpm build</p>
        <p className="text-success">✓ 214 modules transformed</p>
        <p className="text-success">✓ built in 3.42s</p>
        <p>
          $ <span className="animate-pulse">▍</span>
        </p>
      </div>
      <span className="absolute top-[11%] right-2 flex items-center gap-1 rounded-full bg-surface-sheet/85 px-1.5 py-0.5 text-[9px] font-medium text-secondary">
        <span className="size-1.5 animate-pulse rounded-full bg-success" />
        Live
      </span>
      {control ? null : (
        <>
          {/* The Bot's cursor, as a teammate's shows in a shared document. */}
          <div className="ssr-cursor pointer-events-none absolute top-[38%] left-[36%] flex items-start">
            <MousePointer2
              className="size-4"
              style={{
                fill: 'rgb(var(--color-text-primary))',
                stroke: 'rgb(var(--color-surface-sheet))',
              }}
            />
            <span
              className="mt-3.5 -ml-1 flex items-center gap-1 rounded-full py-0.5 pr-2 pl-0.5 text-[9px] font-medium text-main shadow-sm"
              style={{ background: tinted(background, 1) }}
            >
              <AgentAvatar agentId={bot} avatar={avatar} size={12} showBadge={false} />
              {name}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onControl(true)}
            className="absolute inset-0 flex items-center justify-center opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
          >
            <span className="flex items-center gap-1.5 rounded-full bg-surface-sheet px-3 py-1.5 text-[12px] font-medium text-main shadow-md">
              <Hand className="size-3.5" />
              Take control
            </span>
          </button>
        </>
      )}
    </div>
  )
}

/** A Bot's or Task's screen, live, with the screens it has and who drives it. */
export function ComputerPane({ sessionId }: { sessionId: string }) {
  const listed = useAgentSessions(TEAM).data?.find((row) => row.sessionId === sessionId)
  const background = useAgentAvatarBackground(sessionId) ?? listed?.avatarBackground
  const name = listed?.title ?? 'Bot'
  const [screen, setScreen] = useState('box')
  const [control, setControl] = useState(false)
  const screens = [
    { id: 'box', Icon: Monitor, title: 'Studio Box', note: 'Linux desktop · 1280 × 800' },
    {
      id: 'display',
      Icon: AppWindow,
      title: `${name}’s display`,
      note: 'Display :1 · in the background',
    },
  ]

  return (
    <div className="ssr-stack flex min-h-0 flex-1 flex-col overflow-y-auto pt-3 pb-6">
      <div className="flex flex-col gap-2">
        <Screen
          bot={sessionId}
          name={name}
          avatar={listed?.avatar}
          background={background}
          wallpaper={tinted(screen === 'box' ? background : 'slate', 0.4)}
          control={control}
          onControl={setControl}
        />
        <div className="flex items-center gap-2 px-1.5 text-[12px] text-tertiary">
          <span className="min-w-0 flex-1 truncate">
            {control ? 'You’re in control' : `Watching · ${name} is working here`}
          </span>
          <Tooltip side="bottom" content="Full screen">
            <button
              type="button"
              aria-label="Full screen"
              onClick={() => toast.success('Gallery only', 'Full screen')}
              className="flex size-7 items-center justify-center rounded-md text-secondary transition-colors hover:bg-state-hover hover:text-main"
            >
              <Maximize2 className="size-3.5" />
            </button>
          </Tooltip>
        </div>
      </div>
      <Section id="screens" title="Screens" count={screens.length}>
        <ul>
          {screens.map(({ id, Icon, title, note }) => (
            <Row
              key={id}
              icon={<Icon />}
              title={title}
              note={note}
              pressed={screen === id}
              onClick={() => setScreen(id)}
              end={screen === id && <Check className="size-4 shrink-0 text-main" />}
            />
          ))}
        </ul>
      </Section>
      <section aria-label="Control" className="ssr-sec">
        <ul className="ssr-group">
          <Row
            icon={control ? <MousePointer2 /> : <Hand />}
            title="Take control"
            note={
              control ? 'Your clicks and keys go to this screen' : `${name} works while you watch`
            }
            end={<Switch checked={control} onChange={setControl} label="Take control" />}
          />
        </ul>
      </section>
    </div>
  )
}
