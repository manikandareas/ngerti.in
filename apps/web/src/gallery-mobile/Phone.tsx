// The phone: device frame, system bars, tab bar, and pages that push and swipe back.
import clsx from 'clsx'
import { AnimatePresence, motion, MotionConfig, useDragControls } from 'framer-motion'
import { Building2, CalendarCheck, Code2, MessageCircle } from 'lucide-react'

import { Account, Computers, Market, Search } from './Account'
import { BotPage, NewBot } from './BotPages'
import { Chat } from './Chat'
import { Chats } from './Chats'
import { Snack, StatusBar } from './Chrome'
import { Code } from './Code'
import { Connect } from './Connect'
import { Deck } from './Deck'
import { List, Usage } from './Lists'
import { spring } from './motion'
import { Office } from './Office'
import { Remote } from './Remote'
import { Review } from './Review'
import { Sheets } from './Sheets'
import { PhoneContext, useApp, usePhone } from './store'
import { Lock, Widgets } from './System'
import { Talk } from './Talk'
import { Terminal } from './Terminal'
import { Work } from './Work'

import type { Os, Page, Route, Start, Tab } from './store'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

const tabs: [Tab, string, LucideIcon, () => ReactNode][] = [
  ['office', 'Kantor', Building2, Office],
  ['chats', 'Chat', MessageCircle, Chats],
  ['code', 'Code', Code2, Code],
  ['work', 'Kerja', CalendarCheck, Work],
]
const pages: Record<Page, (id: string) => ReactNode> = {
  chat: (id) => <Chat id={id} />,
  bot: (id) => <BotPage id={id} />,
  'new-bot': () => <NewBot />,
  review: (id) => <Review id={id} />,
  terminal: () => <Terminal />,
  remote: (id) => <Remote id={id} />,
  account: () => <Account />,
  computers: () => <Computers />,
  market: () => <Market />,
  usage: () => <Usage />,
  search: () => <Search />,
  list: (id) => <List name={id} />,
}
const covers = { connect: Connect, lock: Lock, widgets: Widgets, deck: Deck }
const darkPages: Page[] = ['review', 'terminal', 'remote']

function TabBar() {
  const { tab, go, os, pending } = useApp()

  return (
    <nav className="m-tabbar" data-os={os} aria-label="Navigasi utama">
      {tabs.map(([key, name, Icon]) => (
        <button
          key={key}
          type="button"
          aria-current={tab === key ? 'page' : undefined}
          onClick={() => go(key)}
          className={clsx('m-tab', tab === key ? 'text-primary' : 'text-tertiary')}
        >
          <span className="m-tab-icon">
            <Icon size={25} strokeWidth={tab === key ? 2.2 : 1.7} aria-hidden />
            {key === 'office' && pending.length > 0 && (
              <span className="m-badge" aria-label={`${String(pending.length)} menunggu`}>
                {pending.length}
              </span>
            )}
          </span>
          {name}
        </button>
      ))}
    </nav>
  )
}

/** One pushed page. Dragging from the left edge peels it off, like the platform's own back gesture. */
function Layer({ route, covered }: { route: Route; covered: boolean }) {
  const { os, pop } = useApp()
  const controls = useDragControls()
  const away = os === 'ios' ? { x: 460, opacity: 1 } : { x: 70, opacity: 0 }

  return (
    <motion.div
      initial={away}
      animate={{ x: covered ? -90 : 0, opacity: 1 }}
      exit={away}
      transition={os === 'ios' ? spring : { duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
      drag="x"
      dragListener={false}
      dragControls={controls}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={{ left: 0, right: 1 }}
      onDragEnd={(_, { offset, velocity }) => {
        if (offset.x > 130 || velocity.x > 500) pop()
      }}
      inert={covered}
      className="absolute inset-0 bg-surface-canvas shadow-[-12px_0_40px_rgba(0,0,0,0.14)]"
    >
      {pages[route.page](route.id)}
      <span
        className="absolute inset-y-0 left-0 z-20 w-4 touch-none"
        onPointerDown={(event) => controls.start(event)}
      />
    </motion.div>
  )
}

export function Phone({
  start,
  os,
  online,
  scale = 1,
  bare = false,
}: {
  start: Start
  os: Os
  online: boolean
  scale?: number
  /** No frame and no drawn status bar: the prototype is open on a real phone. */
  bare?: boolean
}) {
  const phone = usePhone(start, os, online)
  const { stack, cover, tab } = phone
  const Tabbed = tabs.find(([key]) => key === tab)?.[3] ?? Office
  const Cover = cover && covers[cover]
  const top = stack.at(-1)?.page
  const light =
    phone.talking ||
    cover === 'lock' ||
    cover === 'widgets' ||
    (!cover && top !== undefined && darkPages.includes(top))

  return (
    <PhoneContext.Provider value={phone}>
      {/* Drags are measured on the page, while the framed phone is drawn smaller. */}
      <MotionConfig
        reducedMotion="user"
        transformPagePoint={(point) => ({ x: point.x / scale, y: point.y / scale })}
      >
        <div className="m-phone" data-phone data-os={os} data-bare={bare}>
          <div className="m-screen">
            <div className="absolute inset-0 isolate" inert={stack.length > 0 || cover !== null}>
              <Tabbed />
              <TabBar />
            </div>
            <AnimatePresence>
              {stack.map((route, i) => (
                <Layer key={route.key} route={route} covered={i < stack.length - 1} />
              ))}
            </AnimatePresence>
            <Talk />
            <Sheets />
            <AnimatePresence initial={false}>
              {Cover && (
                <motion.div
                  key={cover}
                  initial={{ y: 900 }}
                  animate={{ y: 0 }}
                  exit={{ y: 900 }}
                  transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0 z-[42]"
                >
                  <Cover />
                </motion.div>
              )}
            </AnimatePresence>
            <Snack />
            {!bare && <StatusBar light={light} />}
            {!bare && <span className={clsx('m-home', light ? 'bg-white' : 'bg-action-primary')} />}
          </div>
        </div>
      </MotionConfig>
    </PhoneContext.Provider>
  )
}
