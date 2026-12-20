import clsx from 'clsx'

import { BotAvatarImage } from '../../components/agent/BotAvatarImage'
import { CloudLogo } from '../../components/CloudLogo'
import { Check, ChevronRight, Plus } from '../../components/code/icons'
import { Button } from '../../components/ui/button'

import { Logo } from './ConnectorLogo'

import type { BotTemplate } from './catalogContent'
import type { AppEntry } from './marketplace'
import type { ReactNode } from 'react'

export function AppLogo({ app, size = 22 }: { app: AppEntry; size?: number }) {
  if (!app.provider && app.slug !== 'instabox') return <Logo src={app.logo ?? ''} name={app.name} />

  return (
    <span
      aria-hidden
      className="flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-line-control/70 bg-surface-sheet"
    >
      <CloudLogo provider={app.provider ?? 'instabox'} size={size} />
    </span>
  )
}

export function CatalogGroup({
  title,
  onMore,
  children,
}: {
  title: string
  onMore?: () => void
  children: ReactNode
}) {
  return (
    <section>
      <h2 className="mb-3 text-[16px] font-semibold tracking-[-0.02em]">
        {onMore ? (
          <Button
            variant="plain"
            className="group flex items-center gap-1.5 rounded-md py-1"
            onClick={onMore}
          >
            {title}
            <ChevronRight size={15} className="text-tertiary group-hover:text-primary" />
          </Button>
        ) : (
          title
        )}
      </h2>
      <div className="-mx-2 grid grid-cols-1 gap-y-1 @[610px]:grid-cols-2 @[610px]:gap-x-5 @[760px]:gap-x-9">
        {children}
      </div>
    </section>
  )
}

export { SkillIcon } from '../../components/SkillIcon'

export function CatalogCard({
  icon,
  item,
  onOpen,
  status,
  trailing,
}: {
  icon: ReactNode
  item: { name: string; summary: string; subtitle?: string }
  onOpen: () => void
  status?: string
  trailing?: ReactNode
}) {
  return (
    <Button
      variant="plain"
      onClick={onOpen}
      className="group flex min-w-0 items-center gap-3 rounded-2xl px-2 py-2.5 text-left hover:bg-state-hover active:bg-state-selected"
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span
          className="block truncate text-[14px] font-medium leading-5 tracking-[-0.01em]"
          title={item.name}
        >
          {item.name}
        </span>
        <span
          className="mt-0.5 block truncate text-[13px] leading-5 text-secondary"
          title={item.subtitle ?? item.summary}
        >
          {item.subtitle ?? item.summary}
        </span>
      </span>
      <span className="grid size-7 shrink-0 place-items-center rounded-full text-secondary group-hover:text-primary">
        {trailing ??
          (status ? (
            <span title={status} className="text-status-success">
              <Check aria-label={status} size={17} strokeWidth={2} />
            </span>
          ) : (
            <Plus size={17} />
          ))}
      </span>
    </Button>
  )
}

export function TemplateCard({ bot, onOpen }: { bot: BotTemplate; onOpen: () => void }) {
  return (
    <CatalogCard
      item={bot}
      onOpen={onOpen}
      icon={
        <span
          className={clsx(
            'grid size-9 shrink-0 place-items-center overflow-hidden rounded-[10px]',
            bot.tint,
          )}
        >
          <BotAvatarImage file={bot.avatar} className="pointer-events-none size-9" />
        </span>
      }
      trailing={<ChevronRight size={16} />}
    />
  )
}

export function ManageRow({
  icon,
  name,
  summary,
  note,
  onOpen,
}: {
  icon: ReactNode
  name: string
  summary: string
  note?: ReactNode
  onOpen: () => void
}) {
  return (
    <div>
      <Button
        variant="plain"
        onClick={onOpen}
        className="flex w-full min-w-0 items-center gap-3 rounded-xl px-2 py-3 text-left hover:bg-state-hover"
      >
        {icon}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium" title={name}>
            {name}
          </span>
          <span className="mt-0.5 block truncate text-[13px] text-secondary" title={summary}>
            {summary}
          </span>
        </span>
        {note && <span className="max-w-[32%] truncate text-xs text-secondary">{note}</span>}
        <ChevronRight className="shrink-0 text-tertiary" size={15} />
      </Button>
    </div>
  )
}
