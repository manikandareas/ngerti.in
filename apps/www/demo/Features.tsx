import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AgentAvatar } from '../../web/src/components/agent/AgentAvatar'
import { ChannelMessage } from '../../web/src/components/channels/ChannelPost'
import LiveBrowser from '../../web/src/components/code/browser/LiveBrowser'
import { DM, TEAM, USER, iso } from '../../web/src/gallery-secondary-sidebar/fixtures'
import { base } from '../../web/src/gallery-secondary-sidebar/sampleChats'
import { CategoryIcon } from '../../web/src/views/board/icons'
import { TicketCard } from '../../web/src/views/board/TicketCard'
import { DecisionCard } from '../../web/src/views/inbox/DecisionCard'
import { QuestionRail } from '../../web/src/views/inbox/QuestionRail'
import { AddAgentChoices } from '../../web/src/views/settings/AddAgentChoice'
import { DeskArt } from '../../web/src/views/settings/BoxDesk'
import { DeskAgents, DeskReadings } from '../../web/src/views/settings/BoxDeskInfo'
import { deskModel } from '../../web/src/views/settings/boxDeskModel'
import { LiveDot } from '../../web/src/views/settings/BoxParts'
import { BOX_BADGE, boxState } from '../../web/src/views/settings/boxPresentation'
import { Context } from '../../web/src/views/website/access'
import { WebsiteCard } from '../../web/src/views/website/WebsiteCard'
import type { AgentDevice, ChannelAgent } from '../../web/src/api'
import type { RuntimeInstance } from '../../web/src/types/runtime'
import type { BoardCardItem } from '../../web/src/views/board/types'
import type { InboxQuestion } from '../../web/src/views/inbox/inboxItems'
import { features, type Feature } from '../src/features'
import { showBrowser, type Check } from './browser'
import { milo, nori, pip, post } from './launch'
import '../../web/src/views/settings/agents.css'
import './features.css'

const noop = () => {}

function Message({ text, bot }: { text: string; bot: ChannelAgent }) {
  return (
    <ChannelMessage
      message={post(0, text, bot)}
      first
      fresh={false}
      at={Date.now()}
      agent={bot}
      ownAgent={false}
      viewerId={USER.id}
      teamId={TEAM}
      links={{ channelId: DM, renderLink: (_, children) => children }}
      onOpenSession={noop}
    />
  )
}

function Working({ bot, children }: { bot: ChannelAgent; children: ReactNode }) {
  return (
    <div className="demo-working">
      <AgentAvatar agentId={bot.sessionId} avatar={bot.avatar} size={22} />
      <span>{children}</span>
      <LiveDot />
    </div>
  )
}

function ticket(number: number, title: string, bot: ChannelAgent): BoardCardItem {
  return {
    id: 'ticket-' + number,
    board_id: 'launch',
    column_id: '',
    order: number,
    key: 'WEB-' + number,
    number,
    is_done: false,
    revision: 1,
    title,
    instruction: '',
    priority: 'medium',
    project_id: null,
    assignee_agent_id: bot.sessionId,
    assignee_name: bot.title,
    reviewer_agent_id: null,
    reviewer_name: null,
    run_state: 'idle',
    stage: 'work',
    dependency_ids: [],
    start_requested: false,
    required_artifact_name: null,
    blocker: null,
    submission: null,
    review_feedback: null,
    review_decision: null,
    run_status: null,
    claimed_at: null,
    work_session_id: null,
    review_session_id: null,
    starred: false,
    created_by: USER.id,
    created_by_name: USER.name,
    created_at: iso(40),
    updated_at: iso(40),
    artifacts: [],
  }
}
const report = ticket(12, 'Weekly signup report', pip)
const others = [ticket(13, 'Plan the next newsletter', nori), ticket(11, 'Fix mobile signup', milo)]
const columns = [
  { name: 'Todo', category: 'unstarted' },
  { name: 'In Progress', category: 'started' },
  { name: 'In Review', category: 'review' },
  { name: 'Done', category: 'done' },
] as const

function Board({ beat }: { beat: number }) {
  const card = useRef<HTMLDivElement>(null)
  const slot = useRef<HTMLDivElement>(null)
  const dragging = beat === 1
  const at = [0, 0, 1, 2, 3][beat]
  useLayoutEffect(() => {
    if (!dragging || !card.current || !slot.current) return
    const from = card.current.getBoundingClientRect()
    const to = slot.current.getBoundingClientRect()
    const ticket = card.current
    ticket.style.transform = `translate(${to.left - from.left}px, ${to.top - from.top}px)`
    // A replay can start mid-drag, on this same element.
    return () => {
      ticket.style.transform = ''
    }
  }, [dragging])
  const show = (row: BoardCardItem, category: (typeof columns)[number]['category']) => {
    const bot = [pip, milo, nori].find((item) => item.sessionId === row.assignee_agent_id)!
    return (
      <TicketCard
        card={row}
        category={category}
        project={null}
        lifted={dragging && row.id === report.id}
        assigneeBot={{ id: bot.sessionId, name: bot.title, runtime_label: null, avatar: bot.avatar }}
      />
    )
  }
  return (
    <div className="demo-board" data-end={beat > 2 || undefined}>
      {columns.map(({ name, category }, i) => (
        <section key={name} className="rounded-xl border border-line-control/50 bg-surface-sunken">
          <h3 className="flex items-center gap-2 text-[13px] font-medium text-primary">
            <CategoryIcon category={category} />
            {name}
          </h3>
          {i === at && (
            <div
              key={'report-' + at}
              ref={card}
              data-target="ticket"
              data-dragging={dragging || undefined}
              className={at ? 'demo-enter' : 'demo-ticket'}
            >
              {show(
                {
                  ...report,
                  is_done: beat === 4,
                  stage: beat === 3 ? 'review' : 'work',
                  run_status: beat === 2 || beat === 3 ? 'running' : null,
                },
                category,
              )}
              {beat === 2 && <Working bot={pip}>Pip is on it</Working>}
              {beat === 3 && <Working bot={nori}>Nori is checking</Working>}
            </div>
          )}
          {i === 1 && dragging && <div ref={slot} data-target="slot" className="demo-slot" />}
          {i === 0 && show(others[0], category)}
          {i === 3 && show({ ...others[1], is_done: true }, category)}
        </section>
      ))}
    </div>
  )
}

const GB = 1024 ** 3
const runtimes = (['claude-code', 'codex'] as const).map((provider): RuntimeInstance => ({
  id: 'demo-' + provider,
  provider,
  label: provider,
  status: 'active',
  kind: 'managed',
  createdAt: iso(),
}))

function Machine({ device, children }: { device: AgentDevice; children?: ReactNode }) {
  const state = boxState(device)
  const starting = state === 'creating'
  const away = state === 'stopped'
  return (
    <div className="demo-machine">
      <DeskArt model={deskModel(device)} on={!away}>
        <DeskReadings device={device} metricsStatus={starting ? 'creating' : 'live'} />
        <DeskAgents
          device={device}
          agents={runtimes}
          starting={starting}
          away={away}
          dim={false}
          busy={false}
          onSelect={noop}
          onAdd={noop}
          canAdd={false}
        />
      </DeskArt>
      <h3>{device.label}</h3>
      <p className="text-tertiary">
        {state === 'running' && <LiveDot />}
        {BOX_BADGE[state].label}
      </p>
      {children}
    </div>
  )
}

function Computers({ beat }: { beat: number }) {
  if (beat === 0)
    return (
      <div className="demo-dialog bg-surface-raised">
        <h3>Add computer</h3>
        <AddAgentChoices
          boxAvailable
          cloudComputer
          footer={null}
          onCloud={noop}
          onJoin={noop}
          onCancel={noop}
        />
      </div>
    )
  const machine = (cpuPercent: number, used: number) => ({
    createdAt: new Date().toISOString(),
    metrics: {
      sampledAt: iso(),
      cpuPercent,
      memory: { used: used * GB, total: 16 * GB },
      disk: { used: used * 12 * GB, total: 256 * GB },
    },
  })
  return (
    <div className="demo-machines">
      <Machine
        device={{
          ...machine(12, 9),
          deviceId: 'laptop',
          label: 'Your MacBook',
          platform: 'darwin',
          model: 'MacBook Pro',
          online: beat < 3,
        }}
      />
      <Machine
        device={{
          ...machine(34, 5),
          deviceId: 'cloud',
          label: 'Cloud computer',
          platform: 'linux',
          online: beat > 1,
          box: { provider: 'docker', state: beat > 1 ? 'running' : 'creating' },
        }}
      >
        {beat > 1 && <Working bot={pip}>Pip is checking signups</Working>}
      </Machine>
    </div>
  )
}

const questions = (
  [
    [pip, 'Which month should the report cover?', ['December', 'November']],
    [nori, 'The welcome email is ready. Send it?', ['Send it now', 'Wait until Monday']],
    [milo, 'The signup fix works. Publish it?', ['Yes, publish it', 'Not yet']],
  ] as const
).map(([bot, question, options], i): InboxQuestion => ({
  conversation: { ...base(bot.sessionId, bot.title), avatar: bot.avatar },
  request: {
    id: 'question-' + i,
    category: 'decision',
    question,
    options: [...options],
    askedAt: iso(i + 2),
    status: 'open',
  },
}))

function InboxDemo({ beat }: { beat: number }) {
  const open = questions[beat]
  if (!open)
    return (
      <div className="demo-clear demo-enter">
        <h3>You’re all caught up</h3>
        <Working bot={pip}>Pip is writing the December report</Working>
        <Working bot={nori}>Nori is sending the welcome email</Working>
        <Working bot={milo}>Milo is publishing the signup fix</Working>
      </div>
    )
  return (
    <div className="demo-inbox">
      <aside className="border-r border-line-control/60">
        <QuestionRail rows={questions.slice(beat)} openId={open.request.id} onSelect={noop} />
      </aside>
      <DecisionCard
        key={open.request.id}
        teamId={TEAM}
        conversation={open.conversation}
        bot={undefined}
        request={open.request}
        keys={false}
        onAnswer={noop}
        onSnooze={noop}
        onDismiss={noop}
        onOpenSource={noop}
        onOpenLink={() => false}
      />
    </div>
  )
}

const tabs = [1]
const checks: Check[] = ['stuck', 'yours', 'solved', 'back']

function Browser({ beat }: { beat: number }) {
  // The canvas keeps its own stream, so each beat only swaps the page it draws.
  useLayoutEffect(() => showBrowser(checks[beat]), [beat])
  return (
    <div className="demo-browser">
      <Message
        key={beat === 3 ? 'done' : 'stuck'}
        bot={pip}
        text={
          beat === 3
            ? 'Thanks! I saved the December invoice.'
            : 'This site wants a human. Can you take over?'
        }
      />
      <div className="overflow-hidden rounded-xl border border-line-control bg-surface-raised">
        <LiveBrowser
          teamId={TEAM}
          sessionId="check"
          streamId="check"
          active={1}
          tabs={tabs}
          header={null}
          compact={false}
        />
      </div>
    </div>
  )
}

const access = {
  userId: USER.id,
  teamId: TEAM,
  device: { state: 'unsupported' as const },
  requests: [],
  refresh: async () => {},
  sync: async () => {},
  save: async () => ({ state: 'unsupported' as const }),
  answer: async () => {},
}

function SignIn({ beat }: { beat: number }) {
  if (beat === 2)
    return (
      <div className="demo-signin demo-enter">
        <Message
          bot={pip}
          text="**The attendance report is ready.** Your Mac handled the sign-in, so your password stayed there."
        />
      </div>
    )
  return (
    <Context.Provider value={access}>
      <div className="demo-signin">
        <WebsiteCard
          row={{
            id: 'attendance',
            sessionId: pip.sessionId,
            bot: pip.title,
            work: pip.title,
            routine: false,
            purpose: 'I need last week’s attendance for your team report.',
            origin: 'https://hr.studio.example',
            loginUrl: 'https://hr.studio.example/login',
            device: 'Your MacBook',
            deviceId: 'laptop',
            revision: 1,
            createdAt: iso(),
            expiresAt: iso(-10),
            available: true,
            status: beat ? 'executing' : 'pending',
            stopping: false,
            accounts: [
              { id: 'hr', revision: 1, version: 1, name: 'HR portal', maskedUsername: 'a•••@studio.example' },
            ],
          }}
        />
      </div>
    </Context.Provider>
  )
}

const scenes = {
  board: Board,
  computers: Computers,
  inbox: InboxDemo,
  browser: Browser,
  signin: SignIn,
}

/** What you click in each beat. A button is found by its label; a page inside the canvas by its position. */
type Target = { button?: string; find?: string; at?: [number, number]; drag?: true }
const targets: Record<Feature, (Target | undefined)[]> = {
  board: [{ find: '[data-target=ticket]', at: [0.6, 0.5] }, { find: '[data-target=slot]', at: [0.6, 0.5], drag: true }],
  computers: [{ button: 'Use a private cloud computer' }],
  inbox: [{ button: 'December' }, { button: 'Send it now' }, { button: 'Yes, publish it' }],
  browser: [{ button: 'Take over' }, { find: 'canvas', at: [0.313, 0.61] }, { button: 'Hand back' }],
  signin: [{ button: 'Allow once' }],
}

function locate({ button, find, at = [0.6, 0.6] }: Target) {
  const element = button
    ? [...document.querySelectorAll('button')].find((item) => item.textContent?.includes(button))
    : document.querySelector(find!)
  const box = element?.getBoundingClientRect()
  return box?.width ? { x: box.left + box.width * at[0], y: box.top + box.height * at[1] } : null
}

// A classic arrow on a 10 × 14 grid: X is the outline and o the fill.
const pixels = ['X', 'XX', 'XoX', 'XooX', 'XoooX', 'XooooX', 'XoooooX', 'XooooooX', 'XoooooooX', 'XoooooXXXX', 'XooXooX', 'XoX XooX', 'XX  XooX', 'X    XX']
const pixelPath = (mark: string) =>
  pixels.flatMap((row, y) => [...row].map((cell, x) => (cell === mark ? `M${x} ${y}h1v1h-1z` : ''))).join('')
const outline = pixelPath('X')
const fill = pixelPath('o')

function Pointer({ feature, beat }: { feature: Feature; beat: number }) {
  const target = targets[feature][beat]
  const [place, setPlace] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => {
    if (!target) return
    // The live browser arrives a moment after its scene, and a resize moves every target.
    let timer: number | undefined
    const find = () => {
      clearTimeout(timer)
      const next = locate(target)
      if (next) setPlace(next)
      else timer = window.setTimeout(find, 80)
    }
    // Leave the drag's destination alone once it is measured: the ticket is on its way.
    timer = window.setTimeout(find, target.drag ? 0 : 60)
    window.addEventListener('resize', find)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('resize', find)
    }
  }, [target])
  const ms = features.find((item) => item.id === feature)!.beats[beat]
  return (
    <div
      aria-hidden
      className="demo-pointer"
      data-idle={!target || !place || undefined}
      data-flip={(place && place.x > innerWidth - 70) || undefined}
      data-rise={(place && place.y > innerHeight - 56) || undefined}
      style={{ transform: place ? `translate(${place.x}px, ${place.y}px)` : 'translate(55vw, 92vh)' }}
    >
      {target && !target.drag && <i key={beat} style={{ animationDelay: ms - 380 + 'ms' }} />}
      <svg viewBox="0 0 10 14" shapeRendering="crispEdges">
        <path fill="#fff" d={outline} />
        <path fill="#e65a20" d={fill} />
      </svg>
      <b>You</b>
    </div>
  )
}

export function Features({ feature, beat }: { feature: Feature; beat: number }) {
  const Scene = scenes[feature]
  return (
    <div className="demo-feature bg-surface-canvas text-primary" key={feature}>
      <Scene beat={beat} />
      <Pointer feature={feature} beat={beat} />
    </div>
  )
}
