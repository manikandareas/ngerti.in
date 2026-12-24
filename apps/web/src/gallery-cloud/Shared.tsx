import { useState } from 'react'

import { BotAvatarImage } from '../components/agent/BotAvatarImage'
import { CodexIcon } from '../components/agent/panel/icons'
import { Check, Copy, X } from '../components/code/icons'
import { useModalEscape, useModalFocus } from '../components/modalFocus'
import { Button } from '../components/ui/button'
import { firstAvatar } from '../views/onboarding/setup/firstAvatar'

import type { Account, Demo, Translate } from './scenarios'
import type { ReactNode } from 'react'

export function Face({ demo, size = 32 }: { demo: Demo; size?: number }) {
  return (
    <BotAvatarImage
      file={firstAvatar(demo.look)}
      className="shrink-0"
      style={{ width: size, height: size }}
    />
  )
}

export function AccountMark({ account }: { account: Account }) {
  return account === 'cloud' ? (
    <img src="/favicon.svg" className="size-full rounded-[25%]" alt="" />
  ) : (
    <CodexIcon className="size-full" />
  )
}

// Keep the workspace's focus and Escape behavior inside the resizable preview.
export function Sheet({
  title,
  close,
  children,
  footer,
  art,
}: {
  title: string
  close: () => void
  children: ReactNode
  footer?: ReactNode
  art?: ReactNode
}) {
  const { panelRef, bodyRef, titleId } = useModalFocus(true, false)

  useModalEscape(true, close, panelRef)

  return (
    <div
      className="absolute inset-0 z-30 flex items-center justify-center bg-black/35 p-3"
      onClick={(event) => {
        if (event.target === event.currentTarget) close()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        ref={panelRef}
        className="flex max-h-full w-full max-w-[448px] flex-col overflow-hidden rounded-2xl border border-line-control bg-surface-sheet text-main shadow-2xl outline-none"
      >
        <div className="overflow-y-auto" ref={bodyRef}>
          {art}
          <header className="flex items-start justify-between gap-3 px-5 pb-3 pt-5">
            <h2 className="text-[19px] font-semibold leading-6 tracking-tight" id={titleId}>
              {title}
            </h2>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={document.documentElement.lang === 'en' ? 'Close' : 'Tutup'}
              onClick={close}
            >
              <X />
            </Button>
          </header>
          <div className="space-y-4 px-5 pb-5 text-[13px] leading-5 text-secondary">{children}</div>
        </div>
        {footer && (
          <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line-control/70 p-4">
            {footer}
          </footer>
        )}
      </div>
    </div>
  )
}

export function Reference({ t, code }: { t: Translate; code: string }) {
  const [copied, setCopied] = useState(false)
  const [manual, setManual] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
    } catch {
      setManual(true)
    }
  }
  const title = t('Salin kode bantuan', 'Copy support reference')

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs text-secondary">
      <span>{t('Kode bantuan', 'Support reference')}</span>
      <span className="select-all font-mono">{code}</span>
      <Button
        size="icon-sm"
        variant="ghost"
        title={title}
        aria-label={title}
        onClick={() => void copy()}
      >
        {copied ? <Check className="text-success" /> : <Copy size={14} />}
      </Button>
      <span role="status">
        {copied && t('Disalin', 'Copied')}
        {manual && t('Pilih kode untuk menyalin', 'Select the code to copy')}
      </span>
    </div>
  )
}

export function Pair({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-1 text-[13px]">
      <dt className="text-secondary">{label}</dt>
      <dd className="font-medium tabular-nums text-main">{children}</dd>
    </div>
  )
}
