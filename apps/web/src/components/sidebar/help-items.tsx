import { ArrowDown, ArrowUpRight } from 'lucide-react'

import { api } from '../../api'
import { t } from '../../i18n'
import { CHANGELOG_INDEX_URL } from '../../lib/whatsNew'
import { MenuGroup, MenuItem } from '../ui/menu'

import type { ChangelogEntry } from '../../types/team'
import type { ReadyUpdate } from '../readyUpdate'

function shortDate(date: string): string {
  const parsed = new Date(`${date}T00:00:00`)

  return Number.isNaN(parsed.getTime())
    ? ''
    : parsed.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

function TimelineDot() {
  return (
    <span className="relative z-10 flex h-4 w-4 items-center justify-center">
      <span className="h-[7px] w-[7px] rounded-full border border-line-control bg-main" />
    </span>
  )
}

export function WhatsNewGroup({
  entries,
  onOpenEntry,
}: {
  entries: ChangelogEntry[]
  onOpenEntry: (entry: ChangelogEntry) => void
}) {
  return (
    <MenuGroup>
      <div className="relative">
        <span
          aria-hidden
          className="absolute bottom-4 top-4 left-[17.5px] border-l border-line-control"
        />
        {entries.slice(0, 3).map((entry) => (
          <MenuItem
            key={entry.slug}
            icon={<TimelineDot />}
            hint={<span className="normal-case tracking-normal">{shortDate(entry.date)}</span>}
            onClick={() => onOpenEntry(entry)}
          >
            <span className="block truncate">{entry.title}</span>
          </MenuItem>
        ))}
        <MenuItem
          icon={<TimelineDot />}
          hint={<ArrowUpRight className="h-3.5 w-3.5" />}
          onClick={() => void api.appOpenExternal(CHANGELOG_INDEX_URL)}
        >
          {t('Full changelog')}
        </MenuItem>
      </div>
    </MenuGroup>
  )
}

/** The update a restart installs, its download while a newer one replaces it, and
 * the installer when the last restart came back without it. */
export function UpdateItems({ update, onUpdate }: { update: ReadyUpdate; onUpdate: () => void }) {
  const { installerUrl } = update

  return (
    <>
      {update.percent === null ? (
        <MenuItem icon={<ArrowDown className="h-3.5 w-3.5" />} onClick={onUpdate}>
          {t('Restart to update to {version}', { version: update.version })}
        </MenuItem>
      ) : (
        <MenuItem
          icon={<ArrowDown className="h-3.5 w-3.5" />}
          hint={<span className="tabular-nums">{update.percent}%</span>}
          disabled
        >
          {t('Downloading Ngertiin {version}…', { version: update.version })}
        </MenuItem>
      )}
      {installerUrl && (
        <MenuItem
          icon={<ArrowUpRight className="h-3.5 w-3.5" />}
          onClick={() => void api.appOpenExternal(installerUrl)}
        >
          {t('Download installer')}
        </MenuItem>
      )}
    </>
  )
}
