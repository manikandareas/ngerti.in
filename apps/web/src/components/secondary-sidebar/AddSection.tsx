import { clsx } from 'clsx'
import { Check, Loader2, Search } from 'lucide-react'
import { useState } from 'react'

import { PersonFace } from '../../components/agent/PersonFace'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { Row, Section } from './rows'

import type { Share } from './ShareRows'
import type { Pickable } from '../../components/agent/PersonFace'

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
export function AddSection({ share, chat }: { share: Share; chat: boolean }) {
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
          <Loader2 className="size-3.5 animate-spin" /> {t('Loading teammates…')}
        </p>
      )
    if (!share.invitable.length)
      return (
        <p className="px-2.5 py-2 text-[12px] text-tertiary">
          {t('Everyone in the team is already here.')}
        </p>
      )
    if (!shown.length)
      return <p className="px-2.5 py-2 text-[12px] text-tertiary">{t('No teammates match.')}</p>

    return (
      <ul className="max-h-[208px] overflow-y-auto">
        {shown.map((member) => (
          <Row
            key={member.id}
            icon={<PersonFace person={member} size={24} className="!rounded-full" />}
            title={member.name}
            note={member.agent ? t('Your Bot') : member.email}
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
      <Section id="share-add" title={chat ? t('Add to this chat') : t('Add people')} count={count}>
        <label className="mb-1 flex h-9 items-center gap-2 rounded-[14px] bg-surface-sheet px-3 text-[13px] shadow-[0_1px_2px_rgba(0,0,0,0.06)] focus-within:ring-1 focus-within:ring-line-active">
          <Search className="size-3.5 shrink-0 text-tertiary" />
          <input
            aria-label={t('Search teammates')}
            placeholder={t('Search teammates')}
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
            {share.pending === 'invite' ? t('Adding…') : addLabel(count, chat)}
          </Button>
          {chat && (
            <p className="px-2.5 text-[11.5px] leading-4 text-tertiary">
              {t(
                'Adding your Bot lets everyone here talk to it. Anything that needs approval still waits for you in its own chat.',
              )}
            </p>
          )}
        </div>
      )}
    </>
  )
}

function addLabel(count: number, chat: boolean) {
  if (count) return t('Add ({count})', { count })

  return chat ? t('Add to chat') : t('Add to task')
}
