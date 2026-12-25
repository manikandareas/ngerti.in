// A Bot's own page, and making a new one by shuffling faces.
import { motion } from 'framer-motion'
import { Brain, CalendarClock, Cpu, Dices, MessageCircle, Monitor, Target } from 'lucide-react'
import { useState } from 'react'

import { randomPixelAvatar } from '../../../../packages/pixel-avatar/engine'
import { encodePixelAvatar } from '../../../../packages/pixel-avatar/recipe'
import { BotAvatarImage } from '../components/agent/BotAvatarImage'
import { PixelOffice } from '../components/secondary-sidebar/PixelOffice'
import { AGENT_PROVIDER } from '../types/runtime'

import { botOf, computers } from './data'
import { BigButton, Heading, NavBar, Row, Toggle } from './kit'
import { useApp } from './store'
import { goals } from './workData'

export function BotPage({ id }: { id: string }) {
  const { push, go, setWork, routines, paused, toggleRoutine } = useApp()
  const bot = botOf(id)
  const computer = computers.find((item) => item.id === bot.computer) ?? computers[0]
  const own = goals.filter((goal) => goal.bot === id)
  const icon = 'text-secondary'

  return (
    <div className="flex h-full flex-col bg-surface-canvas">
      <NavBar title={bot.name} />
      <div className="m-scroll grow overflow-y-auto pb-[calc(var(--m-bottom)+16px)]">
        <div className="relative h-[190px] overflow-hidden [&>svg]:absolute [&>svg]:bottom-0 [&>svg]:h-[190px]">
          <PixelOffice layout="lobby" />
          <BotAvatarImage
            file={bot.look}
            idle
            looping={bot.state === 'working'}
            className="absolute bottom-1 left-1/2 -translate-x-1/2"
            style={{ width: 160, height: 160 }}
          />
        </div>
        <div className="px-5 pt-5">
          <h2 className="text-[27px] font-semibold tracking-[-0.015em] text-primary">{bot.name}</h2>
          <p className="mt-0.5 text-[17px] text-secondary">
            {bot.role}. {bot.doing}.
          </p>
          <div className="mt-5 flex gap-2.5">
            <BigButton className="flex-1" onClick={() => push('chat', id)}>
              <MessageCircle size={20} aria-hidden /> Chat
            </BigButton>
            <BigButton tone="quiet" className="flex-1" onClick={() => push('remote', bot.computer)}>
              <Monitor size={20} aria-hidden /> Layar
            </BigButton>
          </div>
        </div>
        <Heading>Tanggung jawab</Heading>
        {own.map((goal) => (
          <Row
            key={goal.id}
            lead={<Target size={22} className={icon} aria-hidden />}
            title={goal.title}
            note={`${goal.state}. ${goal.next}`}
            onClick={() => {
              setWork('goals')
              go('work')
            }}
          />
        ))}
        {routines
          .filter((item) => item.bot === id)
          .map((item) => (
            <Row
              key={item.id}
              lead={<CalendarClock size={22} className={icon} aria-hidden />}
              title={item.title}
              note={`Setiap hari jam ${item.at}`}
              end={
                <Toggle
                  label={item.title}
                  on={!paused.includes(item.id)}
                  onChange={() => toggleRoutine(item.id)}
                />
              }
            />
          ))}
        <Heading>Cara kerjanya</Heading>
        <Row
          lead={<Cpu size={22} className={icon} aria-hidden />}
          title={AGENT_PROVIDER[bot.provider].label}
          note={`Berjalan di ${computer.name}`}
          onClick={() => push('computers')}
        />
        <Row
          lead={<Brain size={22} className={icon} aria-hidden />}
          title="Memori"
          note="Yang ia ingat tentang kamu"
          onClick={() => push('list', 'memory')}
        />
      </div>
    </div>
  )
}

export function NewBot() {
  const { notify, pop, awake } = useApp()
  const [seed, setSeed] = useState(7)
  const [name, setName] = useState('Biji')
  const [home, setHome] = useState('mac')
  const look = encodePixelAvatar(randomPixelAvatar(`mobile-${String(seed)}`))

  return (
    <div className="flex h-full flex-col bg-surface-canvas">
      <NavBar title="Bot baru" />
      <div className="m-scroll flex grow flex-col overflow-y-auto px-5">
        <button
          type="button"
          onClick={() => setSeed((now) => now + 1)}
          aria-label="Kocok wajah"
          className="relative grid min-h-[260px] w-full grow place-items-center"
        >
          <motion.span
            key={seed}
            initial={{ rotate: -14, scale: 0.8 }}
            animate={{ rotate: 0, scale: 1 }}
            transition={{ type: 'spring', stiffness: 420, damping: 13 }}
          >
            <BotAvatarImage file={look} idle style={{ width: 224, height: 224 }} />
          </motion.span>
          <span className="absolute bottom-1 flex min-h-11 items-center gap-2 rounded-full bg-surface-sunken px-5 text-[15px] font-medium text-primary">
            <Dices size={19} aria-hidden /> Kocok wajah
          </span>
        </button>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          aria-label="Nama Bot"
          placeholder="Nama Bot"
          className="mt-6 w-full bg-transparent text-center text-[32px] font-semibold tracking-[-0.02em] text-primary placeholder:text-tertiary"
        />
        <p className="mb-3 mt-7 text-[17px] font-semibold text-primary">Bekerja di</p>
        <div className="mb-6 flex gap-2.5" role="radiogroup" aria-label="Bekerja di">
          {computers
            .filter((item) => awake.includes(item.id))
            .map((item) => (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={home === item.id}
                onClick={() => setHome(item.id)}
                className="m-choice flex-1"
              >
                <span className="block text-[15px] font-semibold text-primary">{item.name}</span>
                <span className="block text-[13px] text-tertiary">{item.runtimes[0].name}</span>
              </button>
            ))}
        </div>
      </div>
      <div className="px-5 pb-[calc(var(--m-bottom)+8px)]">
        <BigButton
          className="w-full"
          disabled={!name.trim()}
          onClick={() => {
            pop()
            notify(`${name.trim()} bergabung. Sapa dulu di Chat.`)
          }}
        >
          Ajak bergabung
        </BigButton>
      </div>
    </div>
  )
}
