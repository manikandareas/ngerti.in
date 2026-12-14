import { t } from '../../i18n'
import { Checkbox } from '../ui/checkbox'
import { IconButton } from '../ui/icon-button'

import { ChevronDown, ChevronUp } from './icons'

import type { useDetailPreferences } from './useDetailPreferences'

export function CustomizeDetails({
  pref,
  card,
  menu,
  move,
  change,
  labels,
}: ReturnType<typeof useDetailPreferences>) {
  return (
    <div className="divide-y divide-line-control rounded-lg border border-line-control px-2">
      {[card, menu].map((group, index) => (
        <div key={index} className="grid gap-1 py-2">
          <span className="text-xs text-tertiary">
            {index === 0 ? t('Task details') : t('More task details')}
          </span>
          {group.map((name, i) => (
            <div key={name} className="flex items-center gap-1">
              <label className="mr-auto flex items-center gap-2">
                <Checkbox
                  checked={!pref.hidden.includes(name)}
                  onCheckedChange={(checked) =>
                    change({
                      ...pref,
                      hidden: checked
                        ? pref.hidden.filter((h) => h !== name)
                        : [...pref.hidden, name],
                    })
                  }
                />
                {labels[name]}
              </label>
              <IconButton
                size="sm"
                label={t('Move up')}
                icon={<ChevronUp />}
                disabled={i === 0}
                onClick={() => move(name, -1)}
              />
              <IconButton
                size="sm"
                label={t('Move down')}
                icon={<ChevronDown />}
                disabled={i === group.length - 1}
                onClick={() => move(name, 1)}
              />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
