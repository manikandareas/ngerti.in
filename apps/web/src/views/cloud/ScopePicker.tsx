import UserGroupIcon from '@hugeicons/core-free-icons/UserGroupIcon'
import UserRoundIcon from '@hugeicons/core-free-icons/UserRoundIcon'
import { HugeiconsIcon } from '@hugeicons/react'

import { RadioGroup, RadioGroupItem } from '../../components/ui/radio-group'
import { t } from '../../i18n'

import type { SkillScope } from '../../api'

type Props = {
  label: string
  value: SkillScope | 'all'
  onChange: (scope: SkillScope) => void
  onAll?: () => void
  disabled?: boolean
  allowPersonal?: boolean
  allowTeam?: boolean
}

export function ScopePicker({
  label,
  value,
  onChange,
  onAll,
  disabled,
  allowPersonal = true,
  allowTeam = true,
}: Props) {
  return (
    <RadioGroup<SkillScope | 'all'>
      aria-label={label}
      value={value}
      disabled={disabled}
      onValueChange={(scope) => (scope === 'all' ? onAll?.() : onChange(scope))}
      className="inline-flex max-w-full items-center gap-0.5 rounded-full bg-surface-sunken p-[3px] ring-1 ring-inset ring-line-control/40 [&_[data-slot=radio-group-item]]:min-h-7 [&_[data-slot=radio-group-item]]:rounded-full [&_[data-slot=radio-group-item]]:px-2.5 [&_[data-slot=radio-group-item]]:py-1 [&_[data-checked]_svg]:text-link"
    >
      {onAll && <RadioGroupItem value="all">{t('All')}</RadioGroupItem>}
      <RadioGroupItem value="personal" disabled={!allowPersonal}>
        <HugeiconsIcon icon={UserRoundIcon} aria-hidden size={15} strokeWidth={1.8} />
        {t('Personal')}
      </RadioGroupItem>
      <RadioGroupItem value="team" disabled={!allowTeam}>
        <HugeiconsIcon icon={UserGroupIcon} aria-hidden size={16} strokeWidth={1.8} />
        {t('Workspace')}
      </RadioGroupItem>
    </RadioGroup>
  )
}
