// A computer drawn as a room: its Bots sit at their desks, and its lights are its power state.
import clsx from 'clsx'

import { BotAvatarImage } from '../components/agent/BotAvatarImage'
import '../components/secondary-sidebar/secondary-sidebar.css'

import { bots } from './data'
import { CloudRoom, Desk, ServerRoom, Shell, StudyRoom } from './roomArt'
import { useApp } from './store'

import type { Bot, Computer } from './data'

const rooms: Record<string, () => React.ReactNode> = {
  mac: StudyRoom,
  cloud: CloudRoom,
  box: ServerRoom,
}

function Bubble({ bot, asleep }: { bot: Bot; asleep: boolean }) {
  if (!asleep && bot.state === 'idle') return <span className="h-7" />

  return (
    <span className={clsx('m-balloon', !asleep && bot.state === 'asks' && 'm-balloon-ask')}>
      {asleep ? 'zz' : bot.state === 'asks' ? '?' : <i aria-hidden />}
    </span>
  )
}

const states = { working: 'bekerja', asks: 'perlu kamu', idle: 'santai' }

export function Room({ computer }: { computer: Computer }) {
  const { awake, waking, push, setCover, wake } = useApp()
  const on = awake.includes(computer.id)
  const Scene = rooms[computer.id]
  const crew = bots.filter((bot) => bot.computer === computer.id)

  return (
    <section
      aria-label={computer.name}
      className="pixel-office office-wall relative h-full w-full shrink-0 snap-center overflow-hidden"
    >
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="xMidYMax slice"
        shapeRendering="crispEdges"
        className="absolute inset-0 size-full"
        aria-hidden
      >
        <Shell />
        <Scene />
      </svg>
      <div className="m-lights" data-on={on} data-waking={waking === computer.id} />
      <div className="absolute inset-x-0 bottom-4 flex justify-evenly">
        {crew.map((bot) => (
          <button
            key={bot.id}
            type="button"
            aria-label={`${bot.name}, ${on ? states[bot.state] : 'tidur'}`}
            onClick={() => (on && bot.state === 'asks' ? setCover('deck') : push('chat', bot.id))}
            className="m-press flex w-[150px] flex-col items-center"
          >
            <Bubble bot={bot} asleep={!on} />
            <BotAvatarImage
              file={bot.look}
              idle={on}
              looping={on && bot.state === 'working'}
              className="-mt-1"
              style={{ width: 96, height: 96, filter: on ? undefined : 'brightness(.45)' }}
            />
            <Desk busy={on && bot.state === 'working'} />
            <span className="mt-1.5 rounded-md bg-[#201d2c] px-2 py-0.5 text-[13px] font-semibold text-white">
              {bot.name}
            </span>
          </button>
        ))}
      </div>
      {!on && (
        <button
          type="button"
          disabled={waking === computer.id}
          onClick={() => wake(computer.id)}
          className="m-press absolute left-1/2 top-[34%] min-h-11 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#ffcc81] px-5 text-[15px] font-semibold text-[#2c1f1a]"
        >
          {waking === computer.id ? 'Membangunkan…' : 'Nyalakan lampu'}
        </button>
      )}
    </section>
  )
}
