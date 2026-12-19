import clsx from 'clsx'
import { Blocks } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../../i18n'
import { Badge } from '../../ui/badge'
import { MenuCheckboxItem } from '../../ui/menu'

import type { ReactElement } from 'react'

type Props = {
  icon: ReactElement | string
  label: string
  description: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  isNew?: boolean
}

/** Uploaded provider marks can be dark on transparent, even in Ink. */
export function AccessOption({ icon, label, description, checked, onCheckedChange, isNew }: Props) {
  const [failedLogo, setFailedLogo] = useState<string>()
  const logo = typeof icon === 'string' && icon !== failedLogo ? icon : ''

  return (
    <MenuCheckboxItem checked={checked} onCheckedChange={onCheckedChange} trailingBox>
      <span className="flex min-w-0 items-center gap-2.5 py-0.5">
        <span
          aria-hidden
          className={clsx(
            'flex size-8 shrink-0 items-center justify-center rounded-[9px] border border-line-control/60',
            logo ? 'bg-white' : 'bg-surface-raised',
          )}
        >
          {logo ? (
            <img
              src={logo}
              alt=""
              className="size-[18px] object-contain"
              onError={() => setFailedLogo(logo)}
            />
          ) : typeof icon === 'string' ? (
            <Blocks size={16} className="text-secondary" />
          ) : (
            icon
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium leading-[18px]" title={label}>
            {label}
          </span>
          {description && (
            <span
              className="block truncate text-[11.5px] leading-4 text-tertiary"
              title={description}
            >
              {description}
            </span>
          )}
        </span>
        {isNew && <Badge>{t('New')}</Badge>}
      </span>
    </MenuCheckboxItem>
  )
}
