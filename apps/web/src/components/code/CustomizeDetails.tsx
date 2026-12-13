import { ChevronDown, ChevronUp } from './icons'
import { t } from '../../i18n'
import { IconButton } from '../ui/icon-button'
import type { useDetailPreferences } from './useDetailPreferences'

export function CustomizeDetails({
  pref,
  move,
  change,
  labels,
}: ReturnType<typeof useDetailPreferences>) {
  return (
    <div className="rounded-lg border border-line-control p-2">
      {pref.order.map((name, i) => (
        <div key={name} className="flex items-center gap-1">
          <label className="mr-auto flex items-center gap-2">
            <input
              type="checkbox"
              checked={!pref.hidden.includes(name)}
              onChange={(e) =>
                change({
                  ...pref,
                  hidden: e.target.checked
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
            onClick={() => move(i, -1)}
          />
          <IconButton
            size="sm"
            label={t('Move down')}
            icon={<ChevronDown />}
            disabled={i === pref.order.length - 1}
            onClick={() => move(i, 1)}
          />
        </div>
      ))}
    </div>
  )
}
