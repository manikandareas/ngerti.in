import clsx from 'clsx'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { adminOnlyText } from './adminOnlyText.ts'
import { useAdminName } from './useAdminName'

import type { ReactNode } from 'react'

/** A settings page's title: what the page is, one line on its scope, and its page-wide actions. */
export function SectionHeader({
  title,
  description,
  actions,
}: {
  title: string
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="mb-10 flex items-start justify-between gap-6">
      <div className="min-w-0">
        <h1 className="text-[24px] font-medium leading-8 tracking-[-0.01em] text-main">{title}</h1>
        {description && (
          <p className="mt-1 text-[13px] leading-relaxed text-tertiary">{description}</p>
        )}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2 pt-1">{actions}</div>}
    </header>
  )
}

export function SettingsTabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: readonly { key: T; label: string }[]
  value: T
  onChange: (key: T) => void
}) {
  return (
    <div className="flex flex-wrap gap-x-5 border-b border-line-control">
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          aria-pressed={value === tab.key}
          onClick={() => onChange(tab.key)}
          className="border-b-2 border-transparent pb-2 text-[13px] font-medium text-tertiary hover:text-main aria-pressed:border-current aria-pressed:text-main"
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

/** A titled block of a settings page: its heading sits above a card of rows. */
export function SettingsGroup({
  title,
  description,
  actions,
  children,
  bare = false,
  className,
}: {
  title?: ReactNode
  description?: ReactNode
  actions?: ReactNode
  children: ReactNode
  /** Leave the content off the card, for content that draws its own surface. */
  bare?: boolean
  className?: string
}) {
  return (
    <section
      data-settings-row={typeof title === 'string' ? title : undefined}
      className={clsx('mt-10 [header+&]:mt-0', className)}
    >
      {(title || description || actions) && (
        <div className="mb-3 flex items-end justify-between gap-4">
          <div className="min-w-0">
            {title && <h2 className="text-[15px] font-medium leading-6 text-main">{title}</h2>}
            {description && (
              <p className="mt-0.5 text-[13px] leading-relaxed text-tertiary">{description}</p>
            )}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </div>
      )}
      {bare ? children : <SettingsCard>{children}</SettingsCard>}
    </section>
  )
}

/** The raised surface rows sit on; rows are divided by a hairline. */
export function SettingsCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={clsx(
        'overflow-hidden rounded-[10px] border border-line-control/80 bg-surface-raised',
        '[&>*+*]:border-t [&>*+*]:border-line-control/50',
        className,
      )}
    >
      {children}
    </div>
  )
}

/**
 * One setting: its name and what it does on the left, its control on the right.
 * `label` also tags the row so a search hit can scroll to it.
 */
export function SettingsRow({
  label,
  description,
  children,
  htmlFor,
  icon,
  disabled = false,
  stacked = false,
  className,
}: {
  label: ReactNode
  description?: ReactNode
  children?: ReactNode
  /** The control the label names, so clicking the label focuses it. */
  htmlFor?: string
  icon?: ReactNode
  /** Shown but not usable here: the reason goes in `description` or the control slot. */
  disabled?: boolean
  /** Put the control under the text, for wide content like a list or a code block. */
  stacked?: boolean
  className?: string
}) {
  const Label = htmlFor ? 'label' : 'div'

  return (
    <div
      data-settings-row={typeof label === 'string' ? label : undefined}
      className={clsx(
        'flex min-h-[58px] gap-x-6 gap-y-3 px-4 py-3',
        stacked ? 'flex-col justify-center' : 'items-center justify-between',
        disabled && 'opacity-55',
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {icon && (
          <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-surface-sunken text-tertiary">
            {icon}
          </div>
        )}
        <div className="min-w-0">
          <Label htmlFor={htmlFor} className="block text-[13px] font-medium leading-5 text-main">
            {label}
          </Label>
          {description && (
            <div className="mt-0.5 text-[12px] leading-[1.45] text-tertiary">{description}</div>
          )}
        </div>
      </div>
      {children !== undefined && children !== null && children !== false && (
        <div
          className={clsx(
            'flex min-w-0 items-center gap-2',
            stacked ? 'w-full' : 'max-w-[60%] shrink-0 justify-end',
          )}
        >
          {children}
        </div>
      )}
    </div>
  )
}

/** A card with nothing in it yet: what is missing, and the action that adds one. */
export function SettingsEmptyRow({
  children,
  action,
}: {
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="flex min-h-[52px] items-center justify-between gap-4 px-4 py-3 text-[13px] text-tertiary">
      <span className="min-w-0">{children}</span>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  )
}

/** The page-width column every form page uses, as Linear's settings do. */
export function SettingsColumn({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-[680px] px-8 pb-20 pt-10">{children}</div>
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <label className="block">
      <span className="block text-[12.5px] font-medium text-secondary mb-1.5">{label}</span>
      {children}
      {hint && <span className="block mt-1.5 text-[12px] text-tertiary">{hint}</span>}
    </label>
  )
}

export function SubHeader({ title }: { title: string }) {
  return <h2 className="text-[15px] font-medium text-main mb-3">{title}</h2>
}

/** A load that failed: what did not load, and the one way forward. Every section uses this. */
export function LoadFailed({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <p role="alert" className="flex flex-wrap items-center gap-2 text-[12.5px] text-tertiary">
      {message}
      <Button type="button" size="sm" variant="secondary" onClick={onRetry}>
        {t('Retry')}
      </Button>
    </p>
  )
}

/** Said under a control a member cannot change, naming who can; not hidden in a tooltip. */
export function AdminOnlyHint({ teamId }: { teamId: string }) {
  const admin = useAdminName(teamId)

  return <p className="mt-2 text-[12px] text-tertiary">{adminOnlyText(admin)}</p>
}
