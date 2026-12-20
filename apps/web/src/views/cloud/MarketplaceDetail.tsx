import { ArrowLeft, ChevronRight, MessageSquare } from '../../components/code/icons'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import type { ReactNode } from 'react'

export function DetailBack({
  onClick,
  label = t('Marketplace'),
  current,
}: {
  onClick: () => void
  label?: string
  current?: string
}) {
  return (
    <div className="-ml-2 mb-7 flex min-w-0 items-center gap-1 text-[13px]">
      <Button variant="ghost" size="sm" className="min-w-0 max-w-[60%]" onClick={onClick}>
        <ArrowLeft size={15} className="shrink-0" />
        <span className="truncate">{label}</span>
      </Button>
      {current && (
        <>
          <ChevronRight size={13} className="shrink-0 text-tertiary" />
          <span className="ml-2 truncate">{current}</span>
        </>
      )}
    </div>
  )
}

export function MarketplaceDetail({
  kind,
  title,
  summary,
  artwork,
  actions,
  aside,
  children,
}: {
  kind: string
  title: string
  summary: string
  artwork: ReactNode
  actions?: ReactNode
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <article className="@container">
      <header className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-64 items-center gap-3.5">
          <div className="grid size-14 shrink-0 place-items-center [&>span]:size-full [&>span]:rounded-2xl [&_img]:size-8 [&_svg]:size-8">
            {artwork}
          </div>
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <h1 className="text-[21px] font-semibold leading-tight tracking-[-0.03em]">{title}</h1>
            <p className="mt-1 text-[13px] leading-5 text-secondary">{kind}</p>
          </div>
        </div>
        {actions && (
          <div className="flex max-w-full flex-wrap items-center gap-2 text-[13px]">{actions}</div>
        )}
      </header>
      {summary && (
        <p className="mb-6 max-w-[78ch] text-[14px] leading-[1.65] text-secondary [overflow-wrap:anywhere]">
          {summary}
        </p>
      )}
      {aside ? (
        <div className="grid grid-cols-1 items-start gap-7 @[700px]:grid-cols-[minmax(0,1fr)_minmax(285px,36%)]">
          <aside className="min-w-0 space-y-4 rounded-2xl border border-line-control/80 bg-surface-sheet p-5 text-[13px] leading-5 @[700px]:col-start-2 @[700px]:row-start-1">
            {aside}
          </aside>
          <div className="min-w-0 space-y-7 @[700px]:col-start-1 @[700px]:row-start-1">
            {children}
          </div>
        </div>
      ) : (
        <div className="min-w-0 space-y-7">{children}</div>
      )}
    </article>
  )
}

export function DetailSection({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-4 border-b border-line-control/70 pb-3 text-[16px] font-semibold tracking-[-0.02em]">
        {title}
      </h2>
      {children}
    </section>
  )
}

export function ExampleRequest({ children }: { children: ReactNode }) {
  return (
    <DetailSection title={t('Example request')}>
      <div className="flex gap-3 rounded-2xl rounded-bl-sm bg-surface-sunken px-4 py-3.5 text-[14px] leading-[1.55]">
        <MessageSquare size={17} className="mt-0.5 shrink-0 text-secondary" />
        <p>{children}</p>
      </div>
    </DetailSection>
  )
}
