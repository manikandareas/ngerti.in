import { ChevronDown } from 'lucide-react'

import { Input } from '../../components/ui/input'

import type { ReactNode } from 'react'

export function Field({
  label,
  value,
  set,
  placeholder,
  secret = false,
}: {
  label: string
  value: string
  set: (value: string) => void
  placeholder?: string
  secret?: boolean
}) {
  return (
    <label className="block min-w-0 flex-1">
      <span className="mb-1.5 block text-[13px] font-medium">{label}</span>
      <Input
        value={value}
        onChange={(event) => set(event.target.value)}
        maxLength={60}
        type={secret ? 'password' : 'text'}
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        className="min-h-10 rounded-[10px] bg-surface-sheet px-3 text-sm focus-visible:ring-1 focus-visible:ring-line-focus"
      />
    </label>
  )
}

export function Select({
  label,
  options,
  value,
  set,
}: {
  label: string
  options: string[]
  value: string
  set: (value: string) => void
}) {
  return (
    <label className="block min-w-0 flex-1">
      <span className="mb-1.5 block text-[13px] font-medium">{label}</span>
      <span className="relative block">
        <select
          className="h-10 w-full appearance-none truncate rounded-[10px] border border-line-control bg-surface-sheet pl-3 pr-8 text-sm outline-none focus:ring-2 focus:ring-line-focus"
          value={value}
          onChange={(event) => set(event.target.value)}
        >
          {options.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <ChevronDown
          size={15}
          className="pointer-events-none absolute right-3 top-3 text-secondary"
        />
      </span>
    </label>
  )
}

export function Toggle({
  checked,
  set,
  children,
  disabled,
}: {
  checked: boolean
  set: (next: boolean) => void
  children: ReactNode
  disabled?: boolean
}) {
  return (
    <label className="flex items-start gap-2.5 text-[13px] leading-5">
      <input
        type="checkbox"
        className="mt-0.5 size-4 shrink-0 accent-action-primary"
        checked={checked}
        disabled={disabled}
        onChange={(event) => set(event.target.checked)}
      />
      {children}
    </label>
  )
}
