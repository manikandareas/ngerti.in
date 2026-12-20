import clsx from 'clsx'
import { ArrowLeft, ArrowRight, Copy, X } from 'lucide-react'
import { useContext, useState } from 'react'

import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { Choice } from '../../components/runtime/RuntimeChoice'
import { Scenery } from '../../components/runtime/Scenery'
import { Button } from '../../components/ui/button'

import { accountName, billing, useFlow, Night } from './flow'

import type { Account } from './flow'
import type { Scene } from '../../components/runtime/Scenery'
import type { ReactNode } from 'react'

export { Choice, Note } from '../../components/runtime/RuntimeChoice'

export function Sheet({
  scene,
  title,
  detail,
  children,
  back,
  actions,
  dismiss,
}: {
  scene: Scene
  title: string
  detail?: ReactNode
  children?: ReactNode
  back?: () => void
  actions?: ReactNode
  dismiss?: () => void
}) {
  const flow = useFlow()
  const night = useContext(Night)
  const [closed, close] = useState(false)

  if (closed)
    return (
      <Button variant="secondary" onClick={() => close(false)}>
        Buka kembali
      </Button>
    )
  const canBack = back ?? flow.route.index > 0
  const control =
    'grid size-8 place-items-center rounded-full bg-surface-sheet/90 text-main shadow-sm transition-colors hover:bg-surface-sheet focus-visible:ring-2 focus-visible:ring-line-focus'

  return (
    <article
      data-surface="dialog"
      role="dialog"
      aria-labelledby="prototype-title"
      className="relative w-full max-w-[460px] overflow-hidden rounded-[20px] bg-surface-raised text-[14px] leading-5 text-main shadow-[0_12px_36px_-14px_rgba(0,0,0,.25),0_2px_6px_rgba(0,0,0,.04)] ring-1 ring-line-control"
    >
      <Scenery scene={scene} dark={night} />
      <div className="absolute inset-x-3 top-3 flex justify-between">
        {canBack && (
          <button
            type="button"
            aria-label="Kembali di dialog"
            className={control}
            onClick={back ?? flow.back}
          >
            <ArrowLeft size={16} />
          </button>
        )}
        <button
          type="button"
          aria-label="Tutup dialog"
          className={clsx(control, 'ml-auto')}
          onClick={dismiss ?? (() => close(true))}
        >
          <X size={16} />
        </button>
      </div>
      <div className="space-y-4 p-5 @[460px]:px-6 @[460px]:pb-6">
        <div>
          <h3
            id="prototype-title"
            className="break-words text-[21px] font-semibold leading-7 tracking-tight"
          >
            {title}
          </h3>
          {detail && (
            <p className="mt-1 text-pretty break-words text-[13px] leading-5 text-secondary">
              {detail}
            </p>
          )}
        </div>
        {children}
        {actions && (
          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">{actions}</div>
        )}
      </div>
    </article>
  )
}

export function Action({
  children,
  onClick,
  disabled,
  secondary,
  arrow = false,
}: {
  children: ReactNode
  onClick: () => void
  disabled?: boolean
  secondary?: boolean
  arrow?: boolean
}) {
  return (
    <Button
      variant={secondary ? 'ghost' : 'primary'}
      className={clsx('min-h-10 max-w-full', !secondary && 'grow')}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
      {arrow && <ArrowRight size={15} />}
    </Button>
  )
}

export function Brand({ account }: { account: Account }) {
  return (
    <AgentProviderIcon
      provider={account === 'external' || account === 'research' ? 'codex' : account}
      className="size-5"
    />
  )
}

export function AccountRow({
  account,
  device,
  onClick,
  selected,
  detail,
}: {
  account: Account
  device?: string
  onClick?: () => void
  selected?: boolean
  detail?: string
}) {
  const flow = useFlow()

  return (
    <Choice
      label={accountName(account, flow)}
      icon={<Brand account={account} />}
      detail={
        detail ??
        [billing(account, flow.data.apiKey && account === flow.data.account), device]
          .filter(Boolean)
          .join(' · ')
      }
      onClick={onClick}
      selected={selected}
    />
  )
}

export function CopyCode({ value }: { value: string }) {
  const [status, set] = useState('')

  return (
    <div className="flex items-center gap-2 rounded-xl bg-surface-sunken p-3">
      <code className="flex-1 select-all break-all text-sm font-medium">{value}</code>
      <Button
        variant="secondary"
        size="sm"
        onClick={() =>
          void navigator.clipboard.writeText(value).then(
            () => set('Tersalin'),
            () => set('Salin manual'),
          )
        }
      >
        {status || (
          <>
            <Copy size={14} /> Salin
          </>
        )}
      </Button>
    </div>
  )
}
