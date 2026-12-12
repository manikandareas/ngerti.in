// Redesign: the titlebar's Share card, drawn in the sidebar's blocks and rows. It runs on the
// production card's state (useSessionShare); only how it is shown is new.
import { Popover } from '@base-ui/react/popover'
import { clsx } from 'clsx'
import { Check, ChevronDown, Copy, Link2, Loader2, Lock, Search, Users, X } from 'lucide-react'
import { useState } from 'react'

import { ComputerUseConfirm } from '../../components/agent/ComputerUseConfirm'
import { PersonFace } from '../../components/agent/PersonFace'
import { agentSessionUrl } from '../../components/agent/sessionUrl'
import { ParticipantMenu } from '../../components/agent/ShareAccess'
import {
  AddedReceipt,
  ShareButtonFace,
  TitlebarDragSuspender,
} from '../../components/agent/ShareCard'
import { useSessionShare } from '../../components/agent/useSessionShare'
import { Button } from '../../components/ui/button'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { toast } from '../../components/ui/toast'

import { LiveDot, Row, Section, chip, presenceLabel } from './rows'
import { iconButton } from './rows'

import type { ChannelAgent, GeneralAccess } from '../../api'
import type { Pickable } from '../../components/agent/PersonFace'

type Share = ReturnType<typeof useSessionShare>
type Person = Share['everyone'][number]

const quiet = 'px-1 text-[12px] text-tertiary hover:text-main disabled:opacity-50'
// The production card's choices (ShareAccess.tsx). A chat has no computer, so only it lets the
// whole team reply.
const ACCESS = [
  { value: 'none', title: 'Only people invited', detail: 'Only you and the people you invite' },
  { value: 'view', title: 'Everyone in the team', detail: 'Can view' },
  { value: 'reply', title: 'Everyone in the team', detail: 'Can view and reply' },
] as const satisfies { value: GeneralAccess; title: string; detail: string }[]

function addLabel(count: number, chat: boolean) {
  if (count === 1) return 'Add 1 person'
  if (count) return `Add ${String(count)} people`

  return chat ? 'Add to chat' : 'Add to task'
}

function LinkRow({ url }: { url: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () =>
    void navigator.clipboard
      .writeText(url)
      .then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      })
      .catch(() => toast.error('Could not copy the link'))

  return (
    <Row
      icon={<Link2 />}
      title="Chat link"
      note={url.replace(/^https?:\/\//, '')}
      end={
        <button type="button" onClick={copy} className={clsx(chip, copied && 'text-success')}>
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      }
    />
  )
}

/** Who in the team sees the chat without an invite; a menu for the owner. */
function AccessRow({
  value,
  editable,
  chat,
  onChange,
}: {
  value: GeneralAccess
  editable: boolean
  chat: boolean
  onChange: (value: GeneralAccess) => void
}) {
  const current = ACCESS.find((option) => option.value === value) ?? ACCESS[0]
  const icon = value === 'none' ? <Lock /> : <Users />

  if (!editable) return <Row icon={icon} title={current.title} note={current.detail} />

  // Row's own markup, as a menu trigger: a Row with onClick is a plain button.
  return (
    <li className="ssr-row rounded-xl transition-colors hover:bg-state-hover">
      <Menu>
        <MenuTrigger className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left data-[popup-open]:bg-state-selected">
          <span className="ssr-icon flex size-8 shrink-0 items-center justify-center rounded-[10px] text-main [&>svg]:size-4">
            {icon}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium leading-[18px] text-main">
              {current.title}
            </span>
            <span className="block truncate text-[11.5px] text-tertiary">{current.detail}</span>
          </span>
          <ChevronDown className="size-4 shrink-0 text-tertiary" />
        </MenuTrigger>
        <MenuContent align="end" className="w-[260px]">
          {ACCESS.filter((option) => chat || option.value !== 'reply').map((option) => (
            <MenuItem
              key={option.value}
              selected={option.value === value}
              icon={
                option.value === 'none' ? (
                  <Lock className="size-3.5" />
                ) : (
                  <Users className="size-3.5" />
                )
              }
              onClick={() => option.value !== value && onChange(option.value)}
            >
              <span className="block">{option.title}</span>
              <span className="block text-[11px] text-tertiary">{option.detail}</span>
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
    </li>
  )
}

function PersonRow({
  person,
  share,
  self,
  canManage,
}: {
  person: Person
  share: Share
  self: boolean
  canManage: boolean
}) {
  const human = !person.isOwner && !person.agent
  const busy = share.pending !== null
  const canReply = person.role !== 'view'
  let note = canReply ? 'Can reply' : 'Can view'

  if (person.isOwner) note = 'Owner'
  else if (person.agent) note = person.agent.presence ? presenceLabel(person.agent.presence) : 'Bot'
  else if (canManage && !self) note = person.email

  return (
    <Row
      icon={
        <span className="relative">
          <PersonFace person={person} size={24} className="!rounded-full" />
          {person.agent?.presence && <LiveDot live={person.agent.presence.state !== 'offline'} />}
        </span>
      }
      title={self ? `${person.name} (you)` : person.name}
      note={note}
      muted={person.deactivated}
      end={
        <>
          {person.agent?.removable && (
            <button
              type="button"
              disabled={busy}
              onClick={() => share.remove(person)}
              className={quiet}
            >
              Remove
            </button>
          )}
          {human && canManage && !self && (
            <ParticipantMenu
              canReply={canReply}
              disabled={busy}
              onAllowReply={() => share.allowReply(person)}
              onRemove={() => share.remove(person)}
            />
          )}
          {human && self && (
            <button
              type="button"
              disabled={busy}
              onClick={() => share.remove(person)}
              className={quiet}
            >
              Leave
            </button>
          )}
        </>
      }
    />
  )
}

function PickMark({ on }: { on: boolean }) {
  return (
    <span
      className={clsx(
        'flex size-5 shrink-0 items-center justify-center rounded-full transition-colors',
        on ? 'bg-action-primary text-inverse' : 'ring-1 ring-inset ring-line-control',
      )}
    >
      {on && <Check className="size-3" strokeWidth={3} />}
    </span>
  )
}

function matches(member: Pickable, needle: string) {
  return member.name.toLowerCase().includes(needle) || member.email.toLowerCase().includes(needle)
}

/** Teammates and the viewer's own Bots to add: a search over rows to pick, then one button. */
function AddSection({ share, chat }: { share: Share; chat: boolean }) {
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const shown = share.invitable.filter((member) => matches(member, needle))
  const picked = new Set(share.picked.map((member) => member.id))
  const count = share.picked.length
  const toggle = (member: Pickable) => {
    share.togglePicked(member)
    setQuery('')
  }

  function rows() {
    if (!share.members)
      return (
        <p className="flex items-center gap-2 px-2.5 py-2 text-[12px] text-tertiary">
          <Loader2 className="size-3.5 animate-spin" /> Loading teammates…
        </p>
      )
    if (!share.invitable.length)
      return (
        <p className="px-2.5 py-2 text-[12px] text-tertiary">
          Everyone in the team is already here.
        </p>
      )
    if (!shown.length)
      return <p className="px-2.5 py-2 text-[12px] text-tertiary">No teammates match.</p>

    return (
      <ul className="max-h-[208px] overflow-y-auto">
        {shown.map((member) => (
          <Row
            key={member.id}
            icon={<PersonFace person={member} size={24} className="!rounded-full" />}
            title={member.name}
            note={member.agent ? 'Your Bot' : member.email}
            pressed={picked.has(member.id)}
            onClick={() => toggle(member)}
            end={<PickMark on={picked.has(member.id)} />}
          />
        ))}
      </ul>
    )
  }

  return (
    <>
      <Section id="share-add" title={chat ? 'Add to this chat' : 'Add people'} count={count}>
        <label className="mb-1 flex h-9 items-center gap-2 rounded-[14px] bg-surface-sheet px-3 text-[13px] shadow-[0_1px_2px_rgba(0,0,0,0.06)] focus-within:ring-1 focus-within:ring-line-active">
          <Search className="size-3.5 shrink-0 text-tertiary" />
          <input
            aria-label="Search teammates"
            placeholder="Search teammates"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || !needle || !shown[0]) return
              event.preventDefault()
              toggle(shown[0])
            }}
            className="min-w-0 flex-1 bg-transparent text-main outline-none placeholder:text-tertiary"
          />
        </label>
        {rows()}
      </Section>
      {share.invitable.length > 0 && (
        <div className="flex flex-col gap-2">
          <Button size="sm" disabled={!count || share.pending !== null} onClick={share.invite}>
            {share.pending === 'invite' && <Loader2 className="size-3.5 animate-spin" />}
            {share.pending === 'invite' ? 'Adding…' : addLabel(count, chat)}
          </Button>
          {chat && (
            <p className="px-2.5 text-[11.5px] leading-4 text-tertiary">
              Adding your Bot lets everyone here talk to it. Anything that needs approval still
              waits for you in its own chat.
            </p>
          )}
        </div>
      )}
    </>
  )
}

/** The titlebar's Share button and its card, in place of the production SessionParticipants. */
export function SharePopover({
  sessionId,
  teamId,
  title,
  currentUserId,
  canManage,
  compact,
  channel,
}: {
  sessionId: string
  teamId: string
  title: string
  currentUserId: string
  canManage: boolean
  compact?: boolean
  channel?: { agents: ChannelAgent[]; ownerId: string; onAgentsChange: () => void }
}) {
  const share = useSessionShare({ sessionId, teamId, currentUserId, canManage, channel })
  const chat = channel !== undefined

  return (
    <Popover.Root onOpenChange={share.onOpenChange}>
      <Popover.Trigger
        title="Share with a teammate"
        className="ssr-share titlebar-no-drag flex h-7 flex-shrink-0 items-center gap-2 rounded-md px-1.5 text-[12px] font-medium text-secondary transition-colors hover:bg-state-hover hover:text-main data-[popup-open]:bg-state-selected data-[popup-open]:text-main"
      >
        <ShareButtonFace participants={share.everyone} compact={compact} />
      </Popover.Trigger>
      <Popover.Portal>
        <TitlebarDragSuspender />
        <Popover.Positioner align="end" sideOffset={6} collisionPadding={12} className="z-[1000]">
          <Popover.Popup
            className={(state) =>
              clsx(
                't-dropdown flex max-h-[min(640px,calc(100vh-80px))] w-[min(360px,calc(100vw-24px))] flex-col overflow-hidden rounded-[22px] bg-surface-sheet shadow-[0_16px_40px_-12px_rgba(0,0,0,0.45)] ring-1 ring-line-control/60 outline-none',
                state.open && 'is-open',
                state.transitionStatus === 'ending' && 'is-closing',
              )
            }
            style={{ transformOrigin: 'top right' }}
          >
            {share.added ? (
              <AddedReceipt
                added={share.added}
                detail="They can view and reply"
                undoing={share.pending === 'undo'}
                onUndo={share.undo}
              />
            ) : (
              <div className="t-share-in flex min-h-0 flex-col">
                <header className="flex shrink-0 items-start gap-2 px-5 pt-4 pb-3">
                  <div className="min-w-0 flex-1">
                    <Popover.Title className="text-[15px] font-semibold text-main">
                      Share
                    </Popover.Title>
                    <p className="truncate text-[12px] text-tertiary">{title}</p>
                  </div>
                  <Popover.Close aria-label="Close" className={clsx('-mr-1.5', iconButton)}>
                    <X className="size-4" />
                  </Popover.Close>
                </header>
                <div className="ssr-stack flex min-h-0 flex-col overflow-y-auto pb-4">
                  <section aria-label="Link" className="ssr-sec">
                    <ul className="ssr-group">
                      <LinkRow url={agentSessionUrl(teamId, sessionId)} />
                      <AccessRow
                        value={share.generalAccess}
                        editable={canManage && share.pending === null}
                        chat={chat}
                        onChange={share.changeGeneralAccess}
                      />
                    </ul>
                  </section>
                  <Section
                    id="share-people"
                    title={chat ? 'In this chat' : 'People'}
                    count={share.everyone.length}
                  >
                    <ul>
                      {share.everyone.map((person) => (
                        <PersonRow
                          key={person.id}
                          person={person}
                          share={share}
                          self={person.id === currentUserId}
                          canManage={canManage}
                        />
                      ))}
                    </ul>
                  </Section>
                  {share.canPick ? (
                    <AddSection share={share} chat={chat} />
                  ) : (
                    <p className="px-2.5 text-[12px] text-tertiary">
                      Only the owner can change who has access.
                    </p>
                  )}
                </div>
              </div>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
      <ComputerUseConfirm request={share.computerUse} onClose={() => share.setComputerUse(null)} />
    </Popover.Root>
  )
}
