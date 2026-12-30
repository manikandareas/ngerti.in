import { useEffect, useRef } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  ArrowRight01Icon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  InformationCircleIcon,
} from '@hugeicons/core-free-icons'
import logo from '../../web/public/favicon.svg'

import type { IconSvgElement } from '@hugeicons/react'
import type { ReactNode } from 'react'
import type { Command, Dashboard, Query, Unit } from './api'

export const pages = [
  'Overview',
  'Users',
  'Waitlist',
  'Usage & credits',
  'Cloud Computers',
  'Billing',
  'Incidents',
  'Audit Logs',
  'Settings',
] as const
export type Page = (typeof pages)[number]
export type Change = {
  command: Command
  title: string
  target: string
  before: string
  after: string
  impact: string
  caseRef?: string
}
export type Desk = {
  data: Dashboard
  choices: { id: string; label: string }[]
  query: Query
  caseRef?: string
  navigate: (page: Page, teamId?: string, ref?: string) => void
  filter: (query: Query) => void
  review: (change: Change) => void
  search: () => void
  person: (userId: string, teamId?: string, edit?: boolean) => void
  edit?: boolean
  back?: { label: string; open: () => void }
  loading: boolean
}
const formatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 })
export const count = (n: number) => formatter.format(n)
export const suffix = (s: string) => s.slice(-6).toUpperCase()
export const teamName = (s: string) => 'Team ' + suffix(s)
export const human = (s: string) =>
  s
    .replaceAll('_', ' ')
    .replace(/\bai\b/g, 'AI')
    .replace(/^./, (c) => c.toUpperCase())
export const date = (s?: string) =>
  s
    ? new Date(s).toLocaleDateString('en-GB', { month: 'short', day: 'numeric', year: 'numeric' })
    : '—'
export const stamp = (s?: string) =>
  s
    ? new Date(s).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '—'
export const time = (s: string) => new Date(s).toLocaleTimeString('en-GB')
export const credits = (n: number) =>
  (n / 1e7).toLocaleString('en-US', { maximumFractionDigits: 7 })
export const duration = (s: number) => {
  const hours = Math.floor(s / 3600)
  const minutes = Math.floor((s % 3600) / 60)
  return (
    [hours && hours + 'h', minutes && minutes + 'm', s % 60 && (s % 60) + 's']
      .filter(Boolean)
      .join(' ') || '0s'
  )
}
export const amount = (v: number, u: Unit) =>
  u === 'ai_nano_usd' ? credits(v) + ' cr' : duration(v)
export const money = (v: number | null | undefined) =>
  v == null
    ? 'Unreported'
    : '$' +
      (v / 1e9).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 9 })
export const active = (until?: string) => !!until && Date.parse(until) > Date.now()
export function Icon({ i, size = 18 }: { i: IconSvgElement; size?: number }) {
  return (
    <HugeiconsIcon
      icon={i}
      size={size}
      strokeWidth={1.65}
      aria-hidden="true"
      className="shrink-0"
    />
  )
}
export function Brand() {
  return (
    <div className="brand">
      <img alt="" width="32" height="32" src={logo} />
      <span>
        Ngertiin <b>Admin</b>
      </span>
    </div>
  )
}
export function Panel({
  title,
  aside,
  children,
  className = '',
}: {
  title: string
  aside?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={'panel ' + className}>
      <header>
        <h2>{title}</h2>
        {aside}
      </header>
      {children}
    </section>
  )
}
export function Table({ labels, children }: { labels: string[]; children: ReactNode }) {
  return (
    <div className="table-wrap" tabIndex={0}>
      <table>
        <thead>
          <tr>
            {labels.map((l) => (
              <th key={l}>{l}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}
export function Pill({
  value,
  label,
  tone,
}: {
  value: string
  label?: string
  tone?: 'good' | 'warn' | 'bad' | 'muted'
}) {
  const status =
    tone ??
    ([
      'running',
      'ready',
      'active',
      'resolved',
      'allowed',
      'recorded',
      'settled',
      'enabled',
      'available',
      'verified',
      'aligned',
      'fresh',
      'retained',
      'completed',
    ].includes(value)
      ? 'good'
      : [
            'unknown',
            'denied',
            'failed',
            'quarantined',
            'suspended',
            'lost',
            'stopped',
            'drift',
            'overdue',
            'cleanup_due',
            'interrupted',
            'error',
            'missing',
            'unreachable',
          ].includes(value)
        ? 'bad'
        : [
              'open',
              'pending',
              'provisioning',
              'pausing',
              'queued',
              'dispatching',
              'acknowledged',
              'stale',
              'expiring',
              'cleanup_pending',
              'deleting',
              'stop_requested',
              'scheduled',
            ].includes(value)
          ? 'warn'
          : 'muted')
  return <span className={'pill ' + status}>{label ?? human(value)}</span>
}
export function Empty({ children, ok = false }: { children: ReactNode; ok?: boolean }) {
  return (
    <div className="empty">
      <Icon i={ok ? CheckmarkCircle02Icon : InformationCircleIcon} size={20} />
      {children}
    </div>
  )
}
export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="facts">
      {rows.map(([key, value]) => (
        <div key={key}>
          <dt>{key}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
export function Link({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button className="text-btn" onClick={onClick}>
      {children}
      <Icon i={ArrowRight01Icon} size={14} />
    </button>
  )
}
export function NeedTeam({ desk }: { desk: Desk }) {
  return (
    <Panel title="Select a team">
      <div className="padded space-y-4">
        <p>Find the user by email, account ID or support reference to review their records.</p>
        <div className="flex flex-wrap gap-2">
          <button className="primary" onClick={() => desk.navigate('Users')}>
            Browse users
          </button>
          <button onClick={desk.search}>Find a user or case</button>
        </div>
      </div>
    </Panel>
  )
}
export function Modal({
  title,
  children,
  close,
  locked = false,
  className,
}: {
  title: string
  children: ReactNode
  close: () => void
  locked?: boolean
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    const focus = el.querySelector<HTMLElement>('[data-focus]')
    focus?.focus()
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        if (!locked) close()
      }}
    >
      <header>
        <h2>{title}</h2>
        <button type="button" className="icon" disabled={locked} aria-label="Close" onClick={close}>
          <Icon i={Cancel01Icon} />
        </button>
      </header>
      {children}
    </dialog>
  )
}
