import { Ellipsis, Globe, History, Pencil, Power, Trash2 } from 'lucide-react'

import { relativeTimeFromNow } from '../../components/agent/panel/textUtils'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../components/ui/menu'
import { t } from '../../i18n'

import type { WebsiteCredential } from './access'

const availability = {
  missing: t('Missing from Keychain'),
  locked: t('Keychain locked'),
  unavailable: t('Device unavailable'),
  offline: t('Device offline'),
  ready: t('Available'),
}

function presentation(row: WebsiteCredential) {
  const muted = 'bg-current opacity-50'

  if (row.status === 'deleted') return { state: t('Removal pending on Mac'), dot: muted }
  if (row.status === 'disabled') return { state: t('Disabled'), dot: muted }
  if (row.availability !== 'ready')
    return { state: availability[row.availability], dot: 'bg-status-warning' }
  if (!row.protected) return { state: t('Manual sign-in only'), dot: muted }

  return { state: availability.ready, dot: 'bg-status-success' }
}

export function CredentialRow({
  row,
  canEdit,
  busy,
  onEdit,
  onActivity,
  onToggle,
  onRemove,
}: {
  row: WebsiteCredential
  canEdit: boolean
  busy: boolean
  onEdit: () => void
  onActivity: () => void
  onToggle: () => void
  onRemove: () => void
}) {
  const { state, dot } = presentation(row)

  return (
    <li className="flex items-center gap-3 py-3 px-4">
      <span className="hidden @sm:grid size-8 shrink-0 place-items-center rounded-lg bg-surface-sunken text-secondary">
        <Globe className="size-4" />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1 @lg:flex-row @lg:items-center @lg:justify-between @lg:gap-4">
        <div className="min-w-0 text-[13px]">
          <bdi className="block font-medium text-main [overflow-wrap:anywhere]">{row.name}</bdi>
          <p className="mt-0.5 text-xs text-secondary [overflow-wrap:anywhere]">
            <bdi dir="ltr">{new URL(row.origin).host}</bdi> · <bdi>{row.maskedUsername}</bdi>
          </p>
        </div>
        <div className="min-w-0 text-xs text-tertiary @lg:max-w-[48%] @lg:text-right">
          <span className="inline-flex items-center gap-1.5 text-secondary">
            <span aria-hidden className={`size-1.5 rounded-full ${dot}`} />
            {state}
          </span>
          <p className="mt-0.5 text-pretty">
            {row.device} ·{' '}
            {row.lastUsedAt ? (
              <time dateTime={row.lastUsedAt} title={new Date(row.lastUsedAt).toLocaleString()}>
                {t('Last used {time}', { time: relativeTimeFromNow(row.lastUsedAt) })}
              </time>
            ) : (
              t('Never used')
            )}
          </p>
        </div>
      </div>
      <Menu>
        <MenuTrigger
          disabled={busy}
          aria-label={t('Manage {name}', { name: row.name })}
          className="flex size-8 shrink-0 items-center justify-center rounded-md text-tertiary hover:bg-state-hover hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus"
        >
          <Ellipsis className="size-4" />
        </MenuTrigger>
        <MenuContent align="end">
          {row.status !== 'deleted' && (
            <MenuItem icon={<Pencil />} disabled={!canEdit} onClick={onEdit}>
              {t('Edit')}
            </MenuItem>
          )}
          <MenuItem icon={<History />} onClick={onActivity}>
            {t('View activity')}
          </MenuItem>
          {row.status !== 'deleted' && (
            <>
              <MenuItem icon={<Power />} onClick={onToggle}>
                {row.status === 'enabled' ? t('Disable') : t('Enable')}
              </MenuItem>
              <MenuSeparator />
              <MenuItem icon={<Trash2 />} destructive onClick={onRemove}>
                {t('Delete')}
              </MenuItem>
            </>
          )}
        </MenuContent>
      </Menu>
    </li>
  )
}
