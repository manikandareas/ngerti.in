import clsx from 'clsx'
import { ArrowLeft, MessageSquareText } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { ReactNode } from 'react'

export function DetailBack({
  onClick,
  label = t('Marketplace'),
}: {
  onClick: () => void
  label?: string
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="-ml-2 mb-4 max-w-full self-start"
      onClick={onClick}
    >
      <ArrowLeft size={15} className="shrink-0" />
      <span className="truncate">{label}</span>
    </Button>
  )
}

export function MarketplaceDetail({
  kind,
  title,
  summary,
  artwork,
  tint = 'bg-avatar-slate',
  aside,
  children,
}: {
  kind: string
  title: string
  summary: string
  artwork: ReactNode
  tint?: string
  aside: ReactNode
  children: ReactNode
}) {
  return (
    <div className="@container">
      <header
        className={clsx(
          'relative isolate flex min-h-40 items-center justify-between gap-2 overflow-hidden rounded-2xl px-5 py-6 text-onattention @[580px]:px-9 @[580px]:py-8',
          tint,
        )}
      >
        <div
          aria-hidden
          className="absolute inset-y-0 right-0 -z-10 w-3/5 opacity-15 [background-image:radial-gradient(currentColor_0.8px,transparent_0.8px)] [background-size:11px_11px] [mask-image:linear-gradient(to_left,black,transparent)]"
        />
        <div className="min-w-0 max-w-xl [overflow-wrap:anywhere]">
          <p className="mb-1 text-[12px] font-medium opacity-70">{kind}</p>
          <h1 className="text-[24px] font-semibold leading-tight tracking-[-0.035em] @[580px]:text-[30px]">
            {title}
          </h1>
          {summary && (
            <p className="mt-2 text-[14px] leading-[1.55] opacity-80 @[580px]:text-[15px]">
              {summary}
            </p>
          )}
        </div>
        <div className="relative flex w-20 shrink-0 items-center justify-center @[480px]:w-36 @[700px]:w-52">
          <div
            aria-hidden
            className="absolute -z-10 aspect-square w-full rounded-full bg-white/35 ring-1 ring-white/60 before:absolute before:-inset-[15%] before:rounded-full before:ring-1 before:ring-white/55"
          />
          {artwork}
        </div>
      </header>
      <div className="mt-6 grid grid-cols-1 items-start gap-7 @[740px]:mt-8 @[740px]:grid-cols-[minmax(0,1fr)_minmax(285px,34%)] @[860px]:gap-12">
        <aside className="min-w-0 space-y-4 rounded-2xl border border-line-control/80 bg-surface-sheet p-5 text-[13px] leading-5 @[740px]:col-start-2 @[740px]:row-start-1">
          {aside}
        </aside>
        <div className="min-w-0 space-y-7 @[740px]:col-start-1 @[740px]:row-start-1">
          {children}
        </div>
      </div>
    </div>
  )
}

export function DetailSection({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-[16px] font-semibold tracking-[-0.02em]">{title}</h2>
      {children}
    </section>
  )
}

export function ExampleRequest({ children }: { children: ReactNode }) {
  return (
    <DetailSection title={t('Example request')}>
      <div className="flex gap-3 rounded-2xl rounded-bl-sm bg-surface-sunken px-4 py-3.5 text-[14px] leading-[1.55]">
        <MessageSquareText size={17} className="mt-0.5 shrink-0 text-secondary" />
        <p>{children}</p>
      </div>
    </DetailSection>
  )
}
