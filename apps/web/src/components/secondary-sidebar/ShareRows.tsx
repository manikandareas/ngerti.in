import { clsx } from 'clsx'
import { Check, ChevronDown, Copy, Link2, Lock, Users } from 'lucide-react'
import { useState } from 'react'

import { PersonFace } from '../../components/agent/PersonFace'
import { ParticipantMenu } from '../../components/agent/ShareAccess'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '../../components/ui/menu'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { presenceLabel } from './rowLabels'
import { LiveDot, Row, chip } from './rows'

import type { GeneralAccess } from '../../api'
import type { useSessionShare } from '../../components/agent/useSessionShare'

export type Share = ReturnType<typeof useSessionShare>
type Person = Share['everyone'][number]

const quiet = 'px-1 text-[12px] text-tertiary hover:text-main disabled:opacity-50'
// The production card's choices (ShareAccess.tsx). A chat has no computer, so only it lets the
// whole team reply.
const ACCESS = [
  {
    value: 'none',
    title: t('Only people invited'),
    detail: t('Only you and the people you invite'),
  },
  { value: 'view', title: t('Everyone in the team'), detail: t('Can view') },
  { value: 'reply', title: t('Everyone in the team'), detail: t('Can view and reply') },
] as const satisfies { value: GeneralAccess; title: string; detail: string }[]

export function LinkRow({ url }: { url: string }) {
  const [copied, setCopied] = useState(false)
  const copy = () =>
    void navigator.clipboard
      .writeText(url)
      .then(() => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      })
      .catch(() => toast.error(t('Could not copy the link')))

  return (
    <Row
      icon={<Link2 />}
      title={t('Chat link')}
      note={url.replace(/^https?:\/\//, '')}
      end={
        <button type="button" onClick={copy} className={clsx(chip, copied && 'text-success')}>
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
          {copied ? t('Copied') : t('Copy')}
        </button>
      }
    />
  )
}

/** Who in the team sees the chat without an invite; a menu for the owner. */
export function AccessRow({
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

export function PersonRow({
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
  let note = canReply ? t('Can reply') : t('Can view')

  if (person.isOwner) note = t('Owner')
  else if (person.agent)
    note = person.agent.presence ? presenceLabel(person.agent.presence) : t('Bot')
  else if (canManage && !self) note = person.email

  return (
    <Row
      icon={
        <span className="relative">
          <PersonFace person={person} size={24} className="!rounded-full" />
          {person.agent?.presence && <LiveDot live={person.agent.presence.state !== 'offline'} />}
        </span>
      }
      title={self ? t('{name} (you)', { name: person.name }) : person.name}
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
              {t('Remove')}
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
              {t('Leave')}
            </button>
          )}
        </>
      }
    />
  )
}
