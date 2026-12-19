import clsx from 'clsx'
import { ArrowUpRight, CheckCircle2, ChevronRight } from 'lucide-react'

import { BotAvatarImage } from '../../components/agent/BotAvatarImage'
import { CloudLogo } from '../../components/CloudLogo'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { Logo } from './ConnectorLogo'

import type { BotTemplate, CatalogSkill } from './catalogContent'
import type { AppEntry } from './marketplace'
import type { ReactNode } from 'react'

export function AppLogo({ app }: { app: AppEntry }) {
  if (!app.provider && app.slug !== 'instabox') return <Logo src={app.logo || ''} name={app.name} />

  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-line-control/60 bg-surface">
      <CloudLogo provider={app.provider ?? 'instabox'} size={21} />
    </span>
  )
}

export function CatalogGroup({
  title,
  onMore,
  children,
}: {
  title?: string
  onMore?: () => void
  children: ReactNode
}) {
  return (
    <section>
      {title && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-[16px] font-semibold tracking-[-0.02em]">{title}</h2>
          {onMore && (
            <Button size="sm" variant="ghost" className="-mr-2" onClick={onMore}>
              {t('View all')}
              <ChevronRight size={14} />
            </Button>
          )}
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 @[520px]:grid-cols-2 @[790px]:grid-cols-3">
        {children}
      </div>
    </section>
  )
}

export function SkillIcon({ skill }: { skill: CatalogSkill }) {
  return (
    <span
      className={clsx(
        'flex size-9 shrink-0 items-center justify-center rounded-[10px] text-onattention',
        skill.tint,
      )}
    >
      <skill.icon size={19} strokeWidth={1.8} />
    </span>
  )
}

export function CatalogCard({
  icon,
  item,
  onOpen,
  status,
}: {
  icon: ReactNode
  item: { name: string; summary: string }
  onOpen: () => void
  status?: string
}) {
  return (
    <Button
      variant="plain"
      onClick={onOpen}
      className="group flex min-w-0 items-start gap-3 rounded-2xl border border-line-control/75 bg-surface-sheet p-4 text-left hover:border-line-active hover:bg-surface-canvas"
    >
      {icon}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-[14px] font-medium leading-5 tracking-[-0.01em]">
          <span className="truncate">{item.name}</span>
          {status && (
            <Badge variant="success" title={status}>
              <CheckCircle2 aria-label={status} size={14} />
            </Badge>
          )}
        </span>
        <span
          className="mt-1 line-clamp-2 text-[12.5px] leading-[18px] text-secondary"
          title={item.summary}
        >
          {item.summary}
        </span>
      </span>
    </Button>
  )
}

export function TemplateCard({ bot, onOpen }: { bot: BotTemplate; onOpen: () => void }) {
  return (
    <Button
      variant="plain"
      onClick={onOpen}
      className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-line-control/75 bg-surface-sheet text-left hover:border-line-active hover:bg-surface-canvas"
    >
      <span
        className={clsx(
          'relative flex h-28 w-full items-center justify-center overflow-hidden text-onattention',
          bot.tint,
        )}
      >
        <span
          aria-hidden
          className="absolute inset-0 opacity-15 [background-image:radial-gradient(currentColor_0.8px,transparent_0.8px)] [background-size:11px_11px]"
        />
        <span
          aria-hidden
          className="absolute -bottom-14 size-40 rounded-full bg-white/35 ring-1 ring-white/50"
        />
        <BotAvatarImage
          file={bot.avatar}
          className="pointer-events-none relative size-24 motion-safe:transition-transform motion-safe:duration-[var(--duration-quick)] motion-safe:group-hover:-translate-y-1"
        />
      </span>
      <span className="block w-full p-4">
        <span className="flex items-center justify-between gap-2 text-[15px] font-semibold tracking-[-0.02em]">
          {bot.name}
          <ArrowUpRight size={15} className="shrink-0 text-tertiary group-hover:text-main" />
        </span>
        <span className="mt-1 block text-[13px] leading-5 text-secondary">{bot.summary}</span>
      </span>
    </Button>
  )
}
